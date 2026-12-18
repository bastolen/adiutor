/**
 * @file Unexpected errors in the app: those pages, server actions, route
 * handlers and the proxy throw on the server (reported by Next.js to
 * `onRequestError` in `src/instrumentation.ts`), and those that break a page
 * in the browser (reported by the error page, `src/app/report-error-action.ts`).
 *
 * The error page shows a reference such as `7KQ2-M9XD` for users to send to
 * an admin. Server errors take theirs from Next's digest
 * (`referenceFromDigest`), so the page knows it without asking; browser
 * errors draw one here and the page shows what comes back. The admin finds
 * the reference in the server log and, for {@link APP_ERROR_RETENTION_DAYS}
 * days, in the `app_error` table, with where it happened, the error's
 * message (without database values) and who was signed in. A failed query
 * is stored as what failed: the reason Postgres or the driver gave, its code
 * and the query's SQL (`describeFailedQuery`), never the values it was sent.
 * Errors on the server and in jobs keep where in the code they happened: the
 * frames of their stack (`storedStack`), each at the place in `src/` it came
 * from, through the build's source maps, read only for an error that's stored.
 */
import { type AppErrorRouteType, type AppErrorSource, appError } from '@/db/schema';
import { withoutControlCharacters } from '@/lib/character-rules';
import { cutText } from '@/lib/cut-text';
import { firstRow } from '@/lib/defined';
import { referenceFromDigest } from '@/lib/error-reference';
import { HELD_MAIL_PATH } from '@/lib/incoming-mail';
import {
  ERROR_MESSAGE_MAX_LENGTH,
  ERROR_NAME_MAX_LENGTH,
  ERROR_PATH_MAX_LENGTH,
  ERROR_QUERY_MAX_LENGTH,
  ERROR_STACK_MAX_LENGTH,
} from '@/lib/input-rules';
import { describeFailedQuery, redactLogValue } from '@/lib/log-redaction';
import { ANSWER_LINK_PATH } from '@/lib/requests';
import { formatStackFrames, framePosition, stackFrameLines } from '@/lib/stack-frames';

import type { ServiceContext } from './context';
import { createReference } from './error-reference';
import { hitRateLimit, ipRateLimitKey, RATE_LIMITS } from './rate-limit';
import { loadBuildSourceMaps } from './source-positions';

/** How many days stored errors are kept (the `retention` job deletes older ones). */
export const APP_ERROR_RETENTION_DAYS = 7;

/**
 * Paths whose next segment is a secret token: invitations, invite links,
 * the answer links of an email about a solution (decision 0033), the links
 * that raise a held mail (decision 0075) and Better Auth's password reset
 * links. The token is never stored or logged.
 */
const SECRET_PATH_PREFIXES = [
  '/invite/',
  '/join/',
  `${ANSWER_LINK_PATH}/`,
  `${HELD_MAIL_PATH}/`,
  '/api/auth/reset-password/',
] as const;

/** An error to record. */
export interface AppErrorReport {
  /** Where it happened. */
  source: AppErrorSource;
  /** The thrown value, or `{ name, message }` as the browser reported it. */
  error: unknown;
  /** Next's digest of the error, if it has one; the reference is taken from it. */
  digest?: string | null;
  /** What the server was doing (server errors only). */
  routeType?: AppErrorRouteType | null;
  /** The route's file path (server errors), or the job's name (job errors). */
  routePath?: string | null;
  /** The page's path; its query string and secret tokens are taken out. */
  path?: string | null;
  /** Who was signed in, if anyone. */
  userId?: string | null;
}

/** A recorded error, as the error page shows it. */
export interface RecordedAppError {
  /** The reference to send to an admin. */
  reference: string;
  /** When it happened. */
  at: Date;
}

/**
 * Makes a text one line, trims it and cuts it to a length. Every run of
 * control characters (line breaks among them) becomes a space, since some of
 * these texts come from whoever sends a request: a path with a line break
 * would otherwise add a line to the log that looks like another error. A
 * text that's cut ends with `…`, within the length (`cutText`).
 *
 * @param text - The text, if any.
 * @param length - The longest it may be.
 * @returns The text, or `null` when there's nothing left.
 */
function shorten(text: string | null | undefined, length: number): string | null {
  return cutText(withoutControlCharacters(text ?? '', ' ').trim(), length) || null;
}

/**
 * Next's digest on one line, trimmed and cut to {@link ERROR_NAME_MAX_LENGTH}
 * without a mark: the reference is worked out from it, so it stays as it came.
 *
 * @param digest - The digest, if any.
 * @returns The digest, or `null` when there's none.
 */
function cleanDigest(digest: string | null | undefined): string | null {
  return (
    withoutControlCharacters(digest ?? '', ' ')
      .trim()
      .slice(0, ERROR_NAME_MAX_LENGTH) || null
  );
}

/**
 * The page path as it's stored and logged: without its query string or
 * fragment (they can hold search terms and sign-in tokens), with the token
 * of a secret link replaced by `[token]`, on one line and shortened.
 *
 * @param path - The path, e.g. `/companies?q=adiutor`.
 * @returns The path, e.g. `/companies`, or `null` when there's none.
 */
export function recordedPath(path: string | null | undefined): string | null {
  const [withoutQuery = ''] = (path ?? '').split(/[?#]/, 1);
  const prefix = SECRET_PATH_PREFIXES.find((secret) =>
    withoutQuery.toLowerCase().startsWith(secret),
  );
  const cleaned = prefix
    ? `${withoutQuery.slice(0, prefix.length)}[token]${withoutQuery.slice(prefix.length).replace(/^[^/]*/, '')}`
    : withoutQuery;
  return shorten(cleaned, ERROR_PATH_MAX_LENGTH);
}

/** An error as it's stored: each part `null` when there's none. */
interface DescribedError {
  /** The error's class name. */
  name: string | null;
  /** What went wrong: the error's message, or for a failed query the reason it failed. */
  message: string | null;
  /** A failed query's code: Postgres's SQL state, or the driver's. */
  code: string | null;
  /** A failed query's SQL, without its values. */
  query: string | null;
}

/**
 * Reads an error's class name and message, with database values taken out
 * (`redactLogValue`): a failed query's parameters, and Postgres's `detail`.
 * A failed query's own message is only its SQL, so it's told by what failed
 * instead (`describeFailedQuery`): the reason as the message, with its code
 * and the SQL apart.
 *
 * @param error - The thrown value, or `{ name, message }` from the browser.
 * @returns The name, message, code and query.
 */
function describeError(error: unknown): DescribedError {
  const failedQuery = describeFailedQuery(error);
  if (failedQuery && error instanceof Error) {
    // Without a reason (no cause, or one without a message), the list still says what it was.
    return { name: error.name, ...failedQuery, message: failedQuery.message ?? 'Failed query' };
  }
  const redacted = redactLogValue(error);
  if (redacted instanceof Error) {
    return { name: redacted.name, message: redacted.message, code: null, query: null };
  }
  if (typeof redacted === 'object' && redacted !== null) {
    const { name, message } = redacted as Record<string, unknown>;
    return {
      name: typeof name === 'string' ? name : null,
      message: typeof message === 'string' ? message : null,
      code: null,
      query: null,
    };
  }
  return {
    name: null,
    message: redacted === undefined ? null : String(redacted),
    code: null,
    query: null,
  };
}

/**
 * Where in the code an error happened, as the error log stores it: the
 * frames of its stack without its message (`stackFrameLines`), each at the
 * place in `src/` it came from through the build's source maps
 * (`loadBuildSourceMaps`), cut to whole frames (`formatStackFrames`).
 *
 * @param error - The error on the server or in a job.
 * @returns The frames, or `null` when there are none or the stack can't be read.
 */
async function storedStack(error: Error): Promise<string | null> {
  try {
    const lines = stackFrameLines(error.stack, error.message);
    if (!lines) {
      return null;
    }
    const root = process.cwd();
    const positions = lines.flatMap((line) => framePosition(line) ?? []);
    const mapPosition = await loadBuildSourceMaps(positions, root);
    return formatStackFrames(lines, { root, length: ERROR_STACK_MAX_LENGTH, mapPosition });
  } catch {
    // A stack that can't be read (a getter that throws, say) never costs the error its row.
    return null;
  }
}

/**
 * Records an unexpected error: one line in the server log with the
 * reference, where it happened and the digest (nothing personal, and never a
 * line break, whatever the request sent), written first, so it's there even
 * when the database isn't; then a row with the error's name and message
 * (database values taken out, on one line, shortened; for a failed query the
 * reason, with its code and SQL apart) and who was signed in.
 * The rows are limited per IP address
 * (`RATE_LIMITS.appErrorsPerIp`), so errors can't be used to fill the table;
 * past the limit the error is only logged. Errors of background jobs have no
 * IP address and no visitor who could cause them, so they're never limited:
 * there are only so many jobs per tick.
 *
 * @param ctx - Service context: the database, and `requestInfo` for the IP
 *   address the limit counts.
 * @param report - The error and where it happened.
 * @returns The reference, when it happened, and whether it was stored.
 * @throws {Error} When the database can't be reached (the line is logged already).
 */
export async function recordAppError(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  report: AppErrorReport,
): Promise<RecordedAppError & { stored: boolean }> {
  const digest = cleanDigest(report.digest);
  const reference = digest ? referenceFromDigest(digest) : createReference();
  const routePath = shorten(report.routePath, ERROR_NAME_MAX_LENGTH);
  const path = recordedPath(report.path);

  const where = [report.source, report.routeType, routePath ?? path].filter(Boolean).join(' ');
  // eslint-disable-next-line no-console -- Where it happened only: the message may name someone, and logs never do.
  console.warn(`App error ${reference}: ${where}${digest ? ` (digest ${digest})` : ''}`);

  const key = await ipRateLimitKey(ctx, 'app-error');
  const allowed =
    report.source === 'job' || (await hitRateLimit(ctx, key, RATE_LIMITS.appErrorsPerIp)).allowed;
  if (!allowed) {
    return { reference, at: new Date(), stored: false };
  }

  const { name, message, code, query } = describeError(report.error);
  // Browser errors send no stack: their frames would name minified chunks, and anyone can send one.
  const stack =
    report.source !== 'browser' && report.error instanceof Error
      ? await storedStack(report.error)
      : null;
  const stored = firstRow(
    await ctx.db
      .insert(appError)
      .values({
        reference,
        digest,
        source: report.source,
        routeType: report.routeType ?? null,
        routePath,
        path,
        name: shorten(name, ERROR_NAME_MAX_LENGTH),
        message: shorten(message, ERROR_MESSAGE_MAX_LENGTH),
        code: shorten(code, ERROR_NAME_MAX_LENGTH),
        query: shorten(query, ERROR_QUERY_MAX_LENGTH),
        stack,
        userId: report.userId ?? null,
      })
      .returning({ at: appError.createdAt }),
    'the stored error',
  );
  return { reference, at: stored.at, stored: true };
}
