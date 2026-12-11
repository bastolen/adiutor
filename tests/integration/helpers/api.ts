/**
 * @file Integration test helpers for access tokens for the API (decision
 * 0081): storing one as making it would, and reading which are revoked.
 */
import { asc, eq } from 'drizzle-orm';

import type { Database } from '@/db';
import { apiToken } from '@/db/schema';
import { firstRow } from '@/lib/defined';

/** What a stored token may be given; everything else gets a default. */
export type ApiTokenRow = Partial<typeof apiToken.$inferInsert>;

/**
 * Stores an access token in use, as making one would (a `read` token for a day, made without a
 * second step).
 *
 * @param db - Test database.
 * @param userId - Whose.
 * @param values - What to store instead of the defaults.
 * @returns Its ID.
 */
export async function storeApiToken(
  db: Database,
  userId: string,
  values: ApiTokenRow = {},
): Promise<string> {
  return firstRow(
    await db
      .insert(apiToken)
      .values({
        userId,
        name: 'Tests',
        tokenHash: crypto.randomUUID(),
        tokenStart: 'ad_tests',
        scopes: ['read'],
        expiresAt: new Date(Date.now() + 86_400_000),
        ...values,
      })
      .returning({ id: apiToken.id }),
    'the stored access token',
  ).id;
}

/**
 * Reads whether each of someone's tokens is revoked.
 *
 * @param db - Test database.
 * @param userId - Whose.
 * @returns Each token's ID and whether it's revoked, oldest first.
 */
export async function apiTokensOf(db: Database, userId: string) {
  const rows = await db
    .select({ id: apiToken.id, revokedAt: apiToken.revokedAt })
    .from(apiToken)
    .where(eq(apiToken.userId, userId))
    .orderBy(asc(apiToken.id));
  return rows.map(({ id, revokedAt }) => ({ id, revoked: revokedAt !== null }));
}
