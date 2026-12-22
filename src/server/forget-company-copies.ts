/**
 * @file Throws away the copies of companies' data that could hold what's
 * being deleted for good (decision 0102), so nothing deleted stays in a
 * download. It imports no other module, so every deletion can call it.
 */
import { eq, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { companyCopy } from '@/db/schema';

/**
 * Takes the lock that starting a copy and deleting for good share, until the
 * transaction ends. Without it a copy started while a deletion is
 * uncommitted would escape {@link forgetCompanyCopies} and still read what's
 * going. Take it after the users' rows and before a request's row (step 6
 * of "Lock order" in `docs/security-measures.md`).
 *
 * @param tx - The transaction.
 */
export async function lockCompanyCopies(tx: DatabaseTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('company-copies', 0))`);
}

/**
 * Deletes a company's copies, or every company's, in the transaction of a
 * deletion for good. Take {@link lockCompanyCopies} before a
 * request's row; call this once what's deleted is locked and before any of
 * it is deleted: a step that's storing holds its copy's row and then locks
 * the files it stores, so the other way round the two would wait for each
 * other. A step that has read what's going but not stored it finds its copy
 * gone and stores nothing.
 *
 * @param tx - The deletion's transaction.
 * @param companyId - The company, or `'all'` when what's deleted can be in any of them.
 */
export async function forgetCompanyCopies(
  tx: DatabaseTransaction,
  companyId: string,
): Promise<void> {
  await lockCompanyCopies(tx);
  await tx
    .delete(companyCopy)
    .where(companyId === 'all' ? undefined : eq(companyCopy.companyId, companyId));
}
