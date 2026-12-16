/**
 * @file What the token and revocation endpoints share (decision 0086): a
 * form body (`application/x-www-form-urlencoded`, RFC 6749 §3.2), read up to
 * {@link MAX_FORM_BYTES} before it's parsed, answers in JSON that nothing
 * keeps, and a limit per IP address on calls whose client, code or token
 * doesn't count. No cookie is read and no CORS header sent: apps call these
 * from their own servers or devices, never from a web page.
 */
import { connection } from 'next/server';

import appContext from '@/server/app-context';
import type { ServiceContext } from '@/server/context';
import type { OAuthAnswer } from '@/server/oauth';
import { hitRateLimit, ipRateLimitKey, RATE_LIMITS } from '@/server/rate-limit';

import { readBodyText } from '../../v1/_lib/body';
import { ApiProblem } from '../../v1/_lib/problem';

/** The largest form read, in bytes: a code, a verifier and a client's secret fit many times. */
const MAX_FORM_BYTES = 8 * 1024;

/** The errors that say a call's client, code or token didn't count. */
const MISSES = new Set(['invalid_client', 'invalid_grant']);

/**
 * An answer in JSON that no browser or proxy keeps (RFC 6749 §5.1).
 *
 * @param answer - The answer.
 * @returns The response.
 */
function respond(answer: OAuthAnswer): Response {
  return Response.json(answer.body, {
    status: answer.status,
    headers: { ...answer.headers, 'Cache-Control': 'no-store', Pragma: 'no-cache' },
  });
}

/**
 * Whether a `Content-Type` header says a form.
 *
 * @param header - The header.
 * @returns Whether it's `application/x-www-form-urlencoded`.
 */
function isForm(header: string | null): boolean {
  return header?.split(';')[0]?.trim().toLowerCase() === 'application/x-www-form-urlencoded';
}

/**
 * Makes a `POST` handler that reads the form and answers with `answer`.
 *
 * @param answer - What the endpoint does with the form and the `Authorization` header.
 * @returns The handler.
 */
export default function oauthRoute(
  answer: (
    ctx: ServiceContext,
    form: URLSearchParams,
    authorization: string | null,
  ) => Promise<OAuthAnswer>,
) {
  return async (request: Request): Promise<Response> => {
    await connection();
    if (!isForm(request.headers.get('content-type'))) {
      return respond({ status: 400, body: { error: 'invalid_request' }, headers: {} });
    }
    let text: string;
    try {
      text = await readBodyText(request, MAX_FORM_BYTES);
    } catch (error) {
      if (error instanceof ApiProblem) {
        return respond({ status: 413, body: { error: 'invalid_request' }, headers: {} });
      }
      throw error;
    }
    const result = await answer(
      appContext,
      new URLSearchParams(text),
      request.headers.get('authorization'),
    );
    const { error } = result.body;
    if (typeof error === 'string' && MISSES.has(error)) {
      const misses = await hitRateLimit(
        appContext,
        await ipRateLimitKey(appContext, 'oauth-miss'),
        RATE_LIMITS.oauthTokenMissesPerIp,
      );
      if (!misses.allowed) {
        return respond({
          status: 429,
          body: { error: 'temporarily_unavailable' },
          headers: { 'Retry-After': String(misses.retryAfterSeconds) },
        });
      }
    }
    return respond(result);
  };
}
