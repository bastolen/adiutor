/**
 * @file The links in emails about requests that sign their recipient in
 * (decision 0036), and the same links in emails about tasks (decision 0091).
 * The job that sends such an email makes a link for its recipient
 * ({@link createRequestLink}, {@link createTaskLink}); a person's click on it
 * signs them in and opens the request or the task ({@link followRequestLink},
 * from Better Auth's endpoint in `src/lib/sign-in/request-link-plugin.ts`), as
 * often as they click it, for 14 days. The session it starts skips the step-up page but proved no
 * second step, so every change that needs a recent confirmation asks for it
 * straight away (`SessionMfa.fromRequestLink` in `src/lib/authz/mfa/`).
 *
 * A link only signs in while its person can still read the request, or the
 * task's project (`taskSignInTarget`, which the tasks decide), and ends early whenever the user's trusted devices are forgotten
 * (`forgetSecondStepSkips` in `./second-step-skips.ts`).
 * Anything that isn't a person's click on a link that can still be used, or
 * that would sign someone else out in that browser, goes to the confirmation
 * page first (`/auth/request-link`), which looks the link up without using
 * it ({@link getRequestLinkView}). Its Continue signs in like a click; with
 * nobody signed in in that browser, the page sends it by itself, since some
 * browsers (Safari) never say a person clicked (decision 0038). Browsers
 * that don't say where a request came from (Safari before 16.4, and every
 * browser on an address that isn't secure) have their Continue checked by
 * its `Origin` instead (decision 0040).
 */
import { and, eq, sql } from 'drizzle-orm';

import { db as appDb, type DatabaseOrTransaction } from '@/db';
import { company, membership, request, requestSignInLink, user } from '@/db/schema';
import { getInternalRequestPermissions, getPermissions } from '@/lib/authz/permissions';
import { defined } from '@/lib/defined';
import { signInPath } from '@/lib/redirect';
import ipAddressOptions from '@/lib/request/ip-address-options';
import isOwnPagePost from '@/lib/request/own-page-post';
import isPersonsClick from '@/lib/request/persons-click';
import { requestInfoFromHeaders } from '@/lib/request/request-info';
import { formatRequestNumber, requestPathWithEntry } from '@/lib/requests';
import { REQUEST_LINK_DAYS, requestLinkPagePath } from '@/lib/sign-in/request-link';
import { generateToken, hashToken } from '@/lib/sign-in/tokens';

import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import {
  assertRateLimit,
  hitRateLimit,
  ipRateLimitKey,
  RATE_LIMITS,
  releaseRateLimitHit,
} from '../rate-limit';
import { taskSignInTarget } from '../tasks';
import type { LinkAccount } from './email-links';
import { type SessionCookieContext, signedSession } from './signed-session';

/**
 * Makes a link for the person an email about a request goes to. Only the
 * token's hash is stored; the token goes into the email's link and nowhere
 * else. Each email gets its own, good for {@link REQUEST_LINK_DAYS} days.
 *
 * @param db - Database client or transaction.
 * @param link - Whom it signs in, and which request it opens.
 * @param link.userId - The person the email goes to.
 * @param link.requestId - The request.
 * @returns The token.
 */
export async function createRequestLink(
  db: DatabaseOrTransaction,
  link: { userId: string; requestId: string },
): Promise<string> {
  const token = generateToken();
  await db.insert(requestSignInLink).values({
    ...link,
    tokenHash: hashToken(token),
    expiresAt: sql`now() + make_interval(days => ${REQUEST_LINK_DAYS})`,
  });
  return token;
}

/**
 * Makes a link for the person an email about a task goes to (decision 0091),
 * as {@link createRequestLink} does for a request.
 *
 * @param db - Database client or transaction.
 * @param link - Whom it signs in, and which task it opens.
 * @param link.userId - The person the email goes to.
 * @param link.taskId - The task.
 * @returns The token.
 */
export async function createTaskLink(
  db: DatabaseOrTransaction,
  link: { userId: string; taskId: string },
): Promise<string> {
  const token = generateToken();
  await db.insert(requestSignInLink).values({
    ...link,
    tokenHash: hashToken(token),
    expiresAt: sql`now() + make_interval(days => ${REQUEST_LINK_DAYS})`,
  });
  return token;
}

/** What a sign-in link opens: a request (decision 0036) or a task (decision 0091). */
export type SignInLinkTarget = 'request' | 'task';

/**
 * What a request link is, for its endpoint and its confirmation page:
 *
 * - `usable`: it signs in (with the account and the request it opens);
 * - `ended`: it expired or was ended early;
 * - `unavailable`: its person can't use it now (deactivated, or can no
 *   longer read the request);
 * - `unknown`: no such link.
 *
 * Only a usable link names its account. A known link says what it opens
 * and names its number and page, so signing in another way can still return
 * there; a task's only while its person reads the task's project now.
 */
export type RequestLinkView =
  | { state: 'unknown' }
  | {
      state: 'ended' | 'unavailable';
      /** What it opens. */
      target: SignInLinkTarget;
      /** Its number, e.g. "AD-142"; `null` for a task its person can't read now. */
      reference: string | null;
      /** Its page, at what the link points at; `null` without a number. */
      path: string | null;
    }
  | {
      state: 'usable';
      /** The link's ID. */
      linkId: string;
      /** What it opens. */
      target: SignInLinkTarget;
      /** The request's or the task's number as people see it, e.g. "AD-142" or "ABC-12". */
      reference: string;
      /** Its page, at what the link points at (without an anchor, which the browser keeps). */
      path: string;
      /** Whom it signs in. */
      account: LinkAccount;
    };

/**
 * Looks a request link up without using it. Each lookup counts against a
 * limit per IP address before it's made, and is given back when the link
 * exists, so only tokens that aren't links count.
 *
 * @param ctx - Service context.
 * @param token - The token from the link (unvalidated input is fine).
 * @param at - What the link points at, for the page it opens (unvalidated input is fine).
 * @param at.entry - The entry: a request's (`?entry=`) or a task's comment (with the earlier
 *   chunks of its history it needs).
 * @param at.rate - The stars a request's rating link stands for.
 * @returns What the link is.
 * @throws {ServiceError} `rate_limited` after too many tokens from this IP
 *   address that aren't links.
 */
export async function getRequestLinkView(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  token: string,
  { entry = null, rate = null }: { entry?: string | null; rate?: string | null } = {},
): Promise<RequestLinkView> {
  const key = await ipRateLimitKey(ctx, 'request-link-miss');
  await assertRateLimit(ctx, key, RATE_LIMITS.requestLinkMissesPerIp);

  const [found] = await ctx.db
    .select({
      id: requestSignInLink.id,
      userId: requestSignInLink.userId,
      taskId: requestSignInLink.taskId,
      ended: sql<boolean>`${requestSignInLink.expiresAt} <= now()`,
      number: request.number,
      companyId: request.companyId,
      companyDeactivatedAt: company.deactivatedAt,
      name: user.name,
      email: user.email,
      deactivatedAt: user.deactivatedAt,
      platformRole: user.platformRole,
      companyRole: membership.role,
    })
    .from(requestSignInLink)
    // A task's link has no request (decision 0091), and so no company either.
    .leftJoin(request, eq(request.id, requestSignInLink.requestId))
    // An internal request has no company (decision 0048), and so no membership counts there.
    .leftJoin(company, eq(company.id, request.companyId))
    .innerJoin(user, eq(user.id, requestSignInLink.userId))
    .leftJoin(
      membership,
      and(eq(membership.userId, requestSignInLink.userId), eq(membership.companyId, company.id)),
    )
    .where(eq(requestSignInLink.tokenHash, hashToken(token)));
  if (!found) {
    return { state: 'unknown' };
  }
  await releaseRateLimitHit(ctx, key);
  if (found.taskId !== null) {
    // Whether they read the task's project now is the tasks' to say, and only then its number.
    const task = await taskSignInTarget(ctx.db, {
      userId: found.userId,
      taskId: found.taskId,
      entry,
    });
    if (found.ended || found.deactivatedAt || task === null) {
      return {
        state: found.ended ? 'ended' : 'unavailable',
        target: 'task',
        reference: task?.reference ?? null,
        path: task?.path ?? null,
      };
    }
    return {
      state: 'usable',
      linkId: found.id,
      target: 'task',
      ...task,
      account: { userId: found.userId, name: found.name, email: found.email },
    };
  }
  // Every link has a request or a task (`request_sign_in_link_one_target`).
  const reference = formatRequestNumber(
    await getRequestPrefix(ctx.db),
    defined(found.number, 'the request of a link without a task'),
  );
  const path = requestPathWithEntry(reference, entry, rate);
  if (found.ended) {
    return { state: 'ended', target: 'request', reference, path };
  }
  // Whether they can read the request now, by the rules its page uses (`getRequestAccess`): for
  // an internal request, their staff role alone.
  const platformRole = found.platformRole ?? null;
  const internal = found.companyId === null;
  const permissions = internal
    ? getInternalRequestPermissions({ platformRole })
    : getPermissions({
        platformRole,
        companyRole: found.companyRole ?? null,
        company: { deactivated: found.companyDeactivatedAt !== null },
      });
  // An internal request has no company to see.
  const mayRead = permissions.has('requests:view') && (internal || permissions.has('company:view'));
  if (found.deactivatedAt || !mayRead) {
    return { state: 'unavailable', target: 'request', reference, path };
  }
  return {
    state: 'usable',
    linkId: found.id,
    target: 'request',
    reference,
    path,
    account: { userId: found.userId, name: found.name, email: found.email },
  };
}

/** What Better Auth's endpoint does with a request link ({@link followRequestLink}). */
export interface RequestLinkOutcome {
  /** Where the browser goes next: the request or task, the confirmation page or the sign-in page. */
  location: string;
  /** Where it goes instead when the sign-in below fails after all: the confirmation page. */
  fallback: string;
  /** Whom to sign in first, with which link; absent when nobody is signed in. */
  signIn?: { userId: string; linkId: string };
}

/** The parts of Better Auth's endpoint context {@link followRequestLink} reads. */
interface RequestLinkContext extends SessionCookieContext {
  /** The request's headers. */
  headers?: Headers;
}

/**
 * Decides what a request link (or a task's) does, for Better Auth's endpoint,
 * which then signs in (when `signIn` is set) and redirects:
 *
 * 1. A link (`GET`) that isn't a person's click (`isPersonsClick`), or a
 *    `POST` that isn't the confirmation page's Continue (`isOwnPagePost`:
 *    a page load a page of this site started, by its `Sec-Fetch-*` headers,
 *    or by its `Origin` where the browser sends none, decision 0040; it
 *    needn't say a person clicked, which Safari never does, decision 0038):
 *    to the confirmation page, so a
 *    mail scanner or link checker gets no session. A `POST` counts only as the
 *    Continue, never as a click: another site's form, clicked, says a
 *    person clicked too, and the browser sends it without the cookies
 *    (`SameSite=Lax`) that would show someone is signed in.
 * 2. A link that isn't usable ({@link getRequestLinkView}): to the
 *    confirmation page, which says so.
 * 3. That person signed in in this browser already: straight to the
 *    request (or task), without a new session.
 * 4. Someone else signed in: to the confirmation page, which says that
 *    continuing switches accounts, unless this is its Continue
 *    (`isOwnPagePost`), pressed: the one the page sends by
 *    itself (`auto`) never switches, since the page may have been rendered
 *    before someone signed in in another tab. A link on one of the site's
 *    pages (one written in a reply) is a same-origin click too, but never a
 *    POST.
 * 5. Past the link's sign-ins for the hour: to the sign-in page, returning
 *    to the request (or task).
 * 6. Otherwise: sign the person in and open the request (or task).
 *
 * Whenever a POST ends on the page again (or the sign-in fails), the page's
 * address says so (`retry`), so the page waits for a click instead of
 * continuing by itself in a loop.
 *
 * @param ctx - The endpoint context (headers and the signed session cookie).
 * @param link - The link.
 * @param link.token - Its token (unvalidated input is fine).
 * @param link.posted - Whether the browser posted it: only the confirmation page's Continue
 *   does, never a link.
 * @param link.auto - Whether the page sent its Continue by itself (decision 0038), which never
 *   switches from someone else signed in.
 * @param link.entry - The entry the link points at, passed on wherever it goes (`?entry=`), so
 *   the request's page shows it whatever the reader's activity filter, and a task's page the
 *   earlier part of its history a comment needs; anything that isn't an entry's ID is left out.
 * @param link.rate - The stars a rating link stands for (decision 0079), passed on the same way
 *   (`?rate=`), so the request's page opens its rating dialog with them chosen; anything but 1
 *   to 5 is left out.
 * @returns Where to go, and whom to sign in first.
 */
export async function followRequestLink(
  ctx: RequestLinkContext,
  {
    token,
    posted,
    auto = false,
    entry = null,
    rate = null,
  }: {
    token: string;
    posted: boolean;
    auto?: boolean;
    entry?: string | null;
    rate?: string | null;
  },
): Promise<RequestLinkOutcome> {
  const headers = ctx.headers ?? new Headers();
  const page = requestLinkPagePath(token, { entry, rate, retry: posted });
  const toPage = { location: page, fallback: page };
  const fromPage = isOwnPagePost(headers, posted);
  if (posted ? !fromPage : !isPersonsClick(headers)) {
    return toPage;
  }
  const service = {
    db: appDb,
    /**
     * Reads where the request came from, for the limit per IP address.
     *
     * @returns IP address and browser.
     */
    requestInfo: async () => requestInfoFromHeaders(headers, ipAddressOptions),
  };
  let view: RequestLinkView;
  try {
    view = await getRequestLinkView(service, token, { entry, rate });
  } catch (error) {
    // Too many tokens that aren't links: the page says so.
    if (error instanceof ServiceError && error.code === 'rate_limited') {
      return toPage;
    }
    throw error;
  }
  if (view.state !== 'usable') {
    return toPage;
  }
  const location = view.path;
  const browser = await signedSession(ctx);
  if (browser?.userId === view.account.userId) {
    return { location, fallback: page };
  }
  if (browser && (!fromPage || auto)) {
    return toPage;
  }
  const { allowed } = await hitRateLimit(
    service,
    `request-link-sign-in:link:${view.linkId}`,
    RATE_LIMITS.requestLinkSignInsPerLink,
  );
  if (!allowed) {
    return { location: signInPath(location), fallback: page };
  }
  return { location, fallback: page, signIn: { userId: view.account.userId, linkId: view.linkId } };
}

/**
 * Notes that a request link signed someone in.
 *
 * @param linkId - The link.
 */
export async function noteRequestLinkUsed(linkId: string): Promise<void> {
  await appDb
    .update(requestSignInLink)
    .set({ lastUsedAt: sql`now()` })
    .where(eq(requestSignInLink.id, linkId));
}
