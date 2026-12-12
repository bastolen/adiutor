/**
 * @file What the API routes' integration tests share: the test database's
 * context (which each test file puts in place of the app's), a token made
 * for someone, and a call with it.
 */
import { apiToken } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { hashApiToken } from '@/server/api';

import { setupTestContext } from '../../../../../tests/integration/helpers';

/**
 * The test database context these tests share. Each test file imports this
 * module afresh (Vitest isolates test files), so each gets its own context.
 */
export const { ctx, db } = setupTestContext();

/**
 * Stores an access token for someone, as making one would.
 *
 * @param userId - Whose.
 * @param values - Anything else about it: its scopes, expiry or revocation.
 * @returns The token, to send.
 */
export async function tokenFor(
  userId: string,
  values: Partial<typeof apiToken.$inferInsert> = {},
): Promise<string> {
  const token = `ad_test-${crypto.randomUUID()}`;
  firstRow(
    await db
      .insert(apiToken)
      .values({
        userId,
        name: 'Tests',
        tokenHash: hashApiToken(token),
        tokenStart: token.slice(0, 8),
        scopes: ['read'],
        expiresAt: new Date(Date.now() + 86_400_000),
        ...values,
      })
      .returning({ id: apiToken.id }),
    'the access token',
  );
  return token;
}

/**
 * A call to a route of the API.
 *
 * @param path - The path, e.g. `/api/v1/me`.
 * @param token - The token to send, if any.
 * @returns The request.
 */
export function call(path: string, token?: string): Request {
  return new Request(`https://adiutor.test${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

/**
 * A call that changes something through the API, with a body in JSON.
 *
 * @param path - The path, e.g. `/api/v1/requests`.
 * @param token - The token to send.
 * @param body - What to send, as JSON; a string is sent as it is.
 * @param options - Options.
 * @param options.method - The method; `POST` when left out.
 * @param options.headers - More headers, or ones in place of the defaults.
 * @returns The request.
 */
export function send(
  path: string,
  token: string,
  body: unknown,
  options: { method?: string; headers?: Record<string, string> } = {},
): Request {
  return new Request(`https://adiutor.test${path}`, {
    method: options.method ?? 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/**
 * The parameters a route gets.
 *
 * @param params - Its parameters.
 * @returns What Next.js passes.
 */
export function routeContext<P>(params: P): { params: Promise<P> } {
  return { params: Promise.resolve(params) };
}
