/**
 * @file What every route of the API shares (decision 0081): the caller from
 * the access token in `Authorization: Bearer` (never a cookie), the token's
 * scope, the rate limits (per token, per person, per IP address for calls
 * without a token that counts, and per token for changes, decision 0082;
 * per connection instead of per token for an app's tokens, decision 0086),
 * the `Idempotency-Key`s (per token, or per connection), and answers in JSON
 * that no browser keeps,
 * refusals as RFC 9457 problem details in English with a stable `code`.
 * Anything else that goes wrong is left to Next.js, which records it.
 */
import { connection } from 'next/server';
import { ZodError } from 'zod';

import type { DatabaseTransaction } from '@/db';
import type { ApiScope } from '@/lib/api-tokens';
import { DEFAULT_LOCALE } from '@/lib/i18n/locales';
import {
  type ApiCaller,
  callerOf,
  callHash,
  claimKey,
  IDEMPOTENCY_KEY_INDEXES,
  isIdempotencyKey,
  keepAnswer,
  type KeptAnswer,
  keyState,
} from '@/server/api';
import appContext from '@/server/app-context';
import {
  type ErrorMessageKey,
  isErrorMessageKey,
  isUniqueViolation,
  ServiceError,
  serviceErrorMessage,
  validationErrorMessage,
} from '@/server/errors';
import { hitRateLimit, ipRateLimitKey, RATE_LIMITS } from '@/server/rate-limit';

import { readBodyText } from './body';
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
  idempotency_key_reused: { status: 422, title: 'Unprocessable Content' },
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

/** What a change stores in its own transaction, for the call that made it. */
export interface ChangeHooks {
  /** Claims the call's `Idempotency-Key`; pass it to the service's `onStored`. */
  onStored?: (tx: DatabaseTransaction) => Promise<void>;
}

/**
 * A route's answer as a response.
 *
 * @param answer - What the route gave.
 * @returns It as it is if it's a response, else as JSON.
 */
function answerOf(answer: unknown): Response {
  return answer instanceof Response ? answer : ok(answer);
}

/**
 * A kept answer, sent again for a call sent again, marked as such.
 *
 * @param answer - The answer.
 * @returns The response.
 */
function replayed(answer: KeptAnswer): Response {
  const headers = {
    ...NO_STORE,
    'Idempotent-Replayed': 'true',
    ...(answer.location === null ? {} : { Location: answer.location }),
  };
  return answer.body === null
    ? new Response(null, { status: answer.status, headers })
    : Response.json(answer.body, { status: answer.status, headers });
}

/**
 * Runs a change sent with an `Idempotency-Key` once (decision 0082): a key
 * seen before with the same call gets its answer again, with another call a
 * 422; a new one is claimed in the change's transaction and gets the answer
 * noted once the change has answered. Two calls with the key at once: the
 * second's change is rolled back, and it gets a 409.
 *
 * @param caller - The caller.
 * @param request - The call.
 * @param key - Its `Idempotency-Key`.
 * @param run - The change, given the call (its body read once) and the hooks to pass on.
 * @returns The answer.
 * @throws {ApiProblem} For a key that isn't one, used for another call, or in use.
 */
async function withIdempotencyKey(
  caller: ApiCaller,
  request: Request,
  key: string,
  run: (call: Request, hooks: ChangeHooks) => Promise<unknown>,
): Promise<Response> {
  if (!isIdempotencyKey(key)) {
    throw new ApiProblem('invalid', 'errors.api.idempotencyKey');
  }
  const text = await readBodyText(request);
  const call = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: text === '' ? null : text,
  });
  const owner = { tokenId: caller.token.id, grantId: caller.token.grantId };
  const hash = callHash(request.method, new URL(request.url).pathname, text);
  const state = await keyState(appContext, owner, key, hash);
  if (state.kind === 'replay') {
    return replayed(state.answer);
  }
  if (state.kind === 'reused') {
    throw new ApiProblem('idempotency_key_reused', 'errors.api.keyReused');
  }
  if (state.kind === 'inUse') {
    throw new ApiProblem('conflict', 'errors.api.keyInUse');
  }
  if (state.kind === 'unanswered') {
    throw new ApiProblem('conflict', 'errors.api.keyUnanswered');
  }
  let answer: Response;
  try {
    answer = answerOf(
      await run(call, {
        /**
         * Claims the key in the change's transaction.
         *
         * @param tx - The change's transaction.
         * @returns When it's claimed.
         */
        onStored: (tx) => claimKey(tx, owner, key, hash),
      }),
    );
  } catch (error) {
    if (IDEMPOTENCY_KEY_INDEXES.some((index) => isUniqueViolation(error, index))) {
      throw new ApiProblem('conflict', 'errors.api.keyInUse');
    }
    throw error;
  }
  const body = await answer.clone().text();
  await keepAnswer(appContext, owner, key, {
    status: answer.status,
    body: body === '' ? null : (JSON.parse(body) as unknown),
    location: answer.headers.get('location'),
  });
  return answer;
}

/**
 * Makes a route of the API: it finds the caller, checks the token's scope
 * and the rate limit, runs the route and answers in JSON.
 *
 * @param scope - What the token must be allowed: `read`, or `write` for a change, which also
 *   counts against the token's limit of changes.
 * @param run - The route: what it answers with, given the caller, the request, its parameters
 *   and what to store with a change ({@link ChangeHooks}); a `Response` (e.g. {@link created})
 *   is sent as it is, anything else as JSON.
 * @param options - Options.
 * @param options.idempotent - Whether a call sent again with its `Idempotency-Key` counts once
 *   ({@link withIdempotencyKey}); the header is ignored by every other route.
 * @returns The route handler.
 */
export function apiRoute<Params = Record<string, never>>(
  scope: ApiScope,
  run: (
    caller: ApiCaller,
    request: Request,
    params: Params,
    hooks: ChangeHooks,
  ) => Promise<unknown>,
  options: { idempotent?: boolean } = {},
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
    // Per token (per connection for an app, across the tokens it gets), and per person across
    // their tokens; a change also per token for changes.
    const perToken =
      caller.token.grantId === null
        ? `token:${caller.token.id}`
        : `connection:${caller.token.grantId}`;
    const calls = [
      await hitRateLimit(appContext, `api:${perToken}`, RATE_LIMITS.apiCallsPerToken),
      await hitRateLimit(appContext, `api:user:${caller.actor.id}`, RATE_LIMITS.apiCallsPerUser),
    ];
    const writes =
      scope === 'write'
        ? [
            await hitRateLimit(
              appContext,
              caller.token.grantId === null
                ? `api:write:${caller.token.id}`
                : `api:write:connection:${caller.token.grantId}`,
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
    const params = await context.params;
    const key = options.idempotent ? request.headers.get('idempotency-key') : null;
    try {
      if (key !== null) {
        return await withIdempotencyKey(caller, request, key, (call, hooks) =>
          run(caller, call, params, hooks),
        );
      }
      return answerOf(await run(caller, request, params, {}));
    } catch (error) {
      return refusalOf(error);
    }
  };
}
