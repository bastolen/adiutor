/**
 * @file The answers the API keeps for a call sent again (decision 0082),
 * once what they quote is deleted for good (decision 0099): a raise's answer
 * is the whole request, a logged time's what was done. They're kept a day,
 * without a foreign key to what they name, so a deletion takes the text out
 * of them itself.
 */
import { inArray, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { apiIdempotency } from '@/db/schema';

/**
 * Empties the kept answers about some requests or logged times. The keys
 * stay, as ones whose answer wasn't noted (status 0): the same call sent
 * again is told so, and never makes the change a second time.
 *
 * @param tx - The deletion's transaction.
 * @param ids - The IDs of the requests and the logged times, which an answer names as its own.
 */
export default async function forgetKeptAnswers(
  tx: DatabaseTransaction,
  ids: readonly string[],
): Promise<void> {
  await tx
    .update(apiIdempotency)
    .set({ status: 0, response: null, location: null })
    .where(inArray(sql<string>`${apiIdempotency.response} #>> '{data,id}'`, [...ids]));
}
