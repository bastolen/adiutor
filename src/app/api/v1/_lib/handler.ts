/**
 * @file What every route of the API shares (decision 0081): the caller from
 * the access token in `Authorization: Bearer` (never a cookie), the token's
 * scope, the rate limits (per token, per person, per IP address for calls
 * without a token that counts, and per token for changes, decision 0082),
 * and answers in JSON that no browser keeps,
 * refusals as RFC 9457 problem details in English with a stable `code`.
 * Anything else that goes wrong is left to Next.js, which records it.
 */
import { connection } from 'next/server';
import { ZodError } from 'zod';

import type { ApiScope } from '@/lib/api-tokens';
import { DEFAULT_LOCALE } from '@/lib/i18n/locales';
import { type ApiCaller, callerOf } from '@/server/api';
import appContext from '@/server/app-context';
import {
  type ErrorMessageKey,
  isErrorMessageKey,
  ServiceError,
  serviceErrorMessage,
  validationErrorMessage,
} from '@/server/errors';
import { hitRateLimit, ipRateLimitKey, RATE_LIMITS } from '@/server/rate-limit';

import { ApiProblem, type ProblemCode } from './problem';

export { ApiProblem, type ProblemCode } from './problem';

/** What a browser or proxy keeps of an answer: nothing. */
const NO_STORE = { 'Cache-Control': 'no-store' };

/** The HTTP status and title of each refusal. */
const PROBLEMS: Record<ProblemCode, { status: number; title: string }> = {
  invalid: { status: 400, title: 'Bad Request' },
  unauthorized: { status: 401, title: 'Unauthorized' },
  forbidden: { status: 403, title: 'Forbidden' },
  insufficient_scope: { status: 403, title: 'Forbidden' },
  not_found: { status: 404, title: 'Not Found' },
  conflict: { status: 409, title: 'Conflict' },
  payload_too_large: { status: 413, title: 'Content Too Large' },
  unsupported_media_type: { status: 415, title: 'Unsupported Media Type' },
  rate_limited: { status: 429, title: 'Too Many Requests' },
};

/**
 * A refusal as RFC 9457 problem details, in English.
 *
 * @param code - What went wrong.
 * @param detail - The sentence that says so.
 * @param headers - More headers, e.g. `Retry-After`.
 * @returns The answer.
 */
export function problem(code: ProblemCode, detail: string, headers: HeadersInit = {}): Response {
  const { status, title } = PROBLEMS[code];
  return Response.json(
    { type: 'about:blank', title, status, code, detail },
    {
      status,
      headers: { ...NO_STORE, ...headers, 'Content-Type': 'application/problem+json' },
    },
  );
}

/**
 * A refusal from an `api` message in English.
 *
 * @param code - What went wrong.
 * @param key - Its message, in the `errors` catalogue.
 * @param headers - More headers.
 * @returns The answer.
 */
function problemFor(code: ProblemCode, key: ErrorMessageKey, headers: HeadersInit = {}): Response {
  return problem(
    code,
    serviceErrorMessage(new ServiceError('invalid', key), DEFAULT_LOCALE),
    headers,
  );
}

/**
 * An answer in JSON that no browser keeps.
 *
 * @param body - What it holds.
 * @returns The answer.
 */
export function ok(body: unknown): Response {
  return Response.json(body, { headers: NO_STORE });
}

/**
 * An answer for something the call made (201 Created), in JSON that no
 * browser keeps.
 *
 * @param body - What it holds; nothing when left out (a note, which the history shows).
 * @param location - The path of what was made, for the `Location` header.
 * @returns The answer.
 */
export function created(body?: unknown, location?: string): Response {
  const headers = { ...NO_STORE, ...(location === undefined ? {} : { Location: location }) };
  return body === undefined
    ? new Response(null, { status: 201, headers })
    : Response.json(body, { status: 201, headers });
}

/**
 * An answer without a body (204 No Content), e.g. for something removed.
 *
 * @returns The answer.
 */
export function noContent(): Response {
  return new Response(null, { status: 204, headers: NO_STORE });
}

/**
 * What a refused value says: the services' message when it has one, else,
 * for a body or parameter the route itself checked, the field and Zod's own
 * words (the API answers in English).
 *
 * @param error - The refusal.
 * @returns The sentence.
 */
function validationDetail(error: ZodError): string {
  const [issue] = error.issues;
  if (!issue || isErrorMessageKey(issue.message)) {
    return validationErrorMessage(error, DEFAULT_LOCALE);
  }
  const field = issue.path.join('.');
  return field === '' ? issue.message : `${field}: ${issue.message}`;
}

/**
 * Turns what a route threw into its refusal; anything that isn't a refusal
 * is thrown again, for Next.js to record.
 *
 * @param error - What was thrown.
 * @returns The answer.
 */
function refusalOf(error: unknown): Response {
  if (error instanceof ZodError) {
    return problem('invalid', validationDetail(error));
  }
  if (error instanceof ApiProblem) {
    return problem(
      error.code,
      serviceErrorMessage(new ServiceError('invalid', error.key, error.values), DEFAULT_LOCALE),
    );
  }
  if (!(error instanceof ServiceError)) {
    throw error;
  }
  const detail = serviceErrorMessage(error, DEFAULT_LOCALE);
  // Neither can happen without a session; answer as the closest kind if a service says so.
  if (error.code === 'signed_in_as' || error.code === 'confirmation_required') {
    return problem('forbidden', detail);
  }
  return problem(error.code, detail);
}

/**
 * Makes a route of the API: it finds the caller, checks the token's scope
 * and the rate limit, runs the route and answers in JSON.
 *
 * @param scope - What the token must be allowed: `read`, or `write` for a change, which also
 *   counts against the token's limit of changes.
 * @param run - The route: what it answers with, given the caller, the request and its
 *   parameters; a `Response` (e.g. {@link created}) is sent as it is, anything else as JSON.
 * @returns The route handler.
 */
export function apiRoute<Params = Record<string, never>>(
  scope: ApiScope,
  run: (caller: ApiCaller, request: Request, params: Params) => Promise<unknown>,
) {
  return async (request: Request, context: { params: Promise<Params> }): Promise<Response> => {
    await connection();
    const caller = await callerOf(appContext, request.headers.get('authorization'));
    if (!caller) {
      // Each call without a token that counts is counted against its IP address.
      const misses = await hitRateLimit(
        appContext,
        await ipRateLimitKey(appContext, 'api-miss'),
        RATE_LIMITS.apiMissesPerIp,
      );
      if (!misses.allowed) {
        return problemFor('rate_limited', 'errors.api.rateLimited', {
          'Retry-After': String(misses.retryAfterSeconds),
        });
      }
      return problemFor('unauthorized', 'errors.api.unauthorized', {
        'WWW-Authenticate': 'Bearer',
      });
    }
    if (!caller.token.scopes.includes(scope)) {
      return problemFor('insufficient_scope', 'errors.api.scope', {
        'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${scope}"`,
      });
    }
    // Per token, and per person across their tokens; a change also per token for changes.
    const calls = [
      await hitRateLimit(appContext, `api:token:${caller.token.id}`, RATE_LIMITS.apiCallsPerToken),
      await hitRateLimit(appContext, `api:user:${caller.actor.id}`, RATE_LIMITS.apiCallsPerUser),
    ];
    const writes =
      scope === 'write'
        ? [
            await hitRateLimit(
              appContext,
              `api:write:${caller.token.id}`,
              RATE_LIMITS.apiWritesPerToken,
            ),
          ]
        : [];
    const refused = [...calls, ...writes].filter(({ allowed }) => !allowed);
    if (refused.length > 0) {
      const wait = Math.max(...refused.map(({ retryAfterSeconds }) => retryAfterSeconds));
      const key = calls.every(({ allowed }) => allowed)
        ? 'errors.api.writesLimited'
        : 'errors.api.rateLimited';
      return problemFor('rate_limited', key, { 'Retry-After': String(wait) });
    }
    try {
      const answer = await run(caller, request, await context.params);
      return answer instanceof Response ? answer : ok(answer);
    } catch (error) {
      return refusalOf(error);
    }
  };
}
