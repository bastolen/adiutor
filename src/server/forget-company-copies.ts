/**
 * @file Throws away the copies of companies' data that could hold what's
 * being deleted for good (decisions 0102 and 0103), so nothing deleted stays
 * in a download. It imports no other module, so every deletion can call it.
 */
import { and, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import {
  companyCopy,
  companyCopyEntry,
  projectCompany,
  request,
  requestEntry,
  requestLink,
} from '@/db/schema';

/**
 * Takes the lock that starting a copy and deleting for good share, until the
 * transaction ends. Without it a copy started while a deletion is
 * uncommitted would escape {@link forgetCompanyCopies} and still read what's
 * going. Take it after the users' and memberships' rows and before a
 * request's or a project's row (step 6 of "Lock order" in
 * `docs/security-measures.md`).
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

/**
 * Deletes the copies that could hold something of a project, in the
 * transaction of a deletion for good of the project, one of its tasks or an
 * earlier version of a task's text (decision 0103): those of every company
 * with access to it now, those that hold a file of it already (a company that
 * lost its access since), and those whose next step works on it or on a
 * first project it hasn't stored the key of. Take
 * {@link lockCompanyCopies} before the project's row, and call this as
 * {@link forgetCompanyCopies} is called: once what's deleted is locked and
 * before any of it is deleted.
 *
 * @param tx - The deletion's transaction.
 * @param project - The project.
 * @param project.id - Its ID.
 * @param project.key - Its key, which names its folder in a copy (`projects/ABC/`).
 */
export async function forgetProjectCopies(
  tx: DatabaseTransaction,
  project: { id: string; key: string },
): Promise<void> {
  await lockCompanyCopies(tx);
  const folder = `projects/${project.key}/`;
  await tx.delete(companyCopy).where(
    or(
      inArray(
        companyCopy.companyId,
        tx
          .select({ id: projectCompany.companyId })
          .from(projectCompany)
          .where(eq(projectCompany.projectId, project.id)),
      ),
      eq(companyCopy.projectKey, project.key),
      // A step that's about to read the first project: which one isn't stored yet.
      and(eq(companyCopy.stage, 'projects'), isNull(companyCopy.projectKey)),
      exists(
        tx
          .select({ one: sql`1` })
          .from(companyCopyEntry)
          .where(
            and(
              eq(companyCopyEntry.copyId, companyCopy.id),
              sql`left(${companyCopyEntry.path}, ${folder.length}) = ${folder}`,
            ),
          ),
      ),
    ),
  );
}

/**
 * Deletes the staff's copies (decision 0103) that could name a request that's
 * being deleted for good although it isn't their company's: those of every
 * company with a request linked to it now, or whose history names it (a link
 * or a merge, also one undone since). Call it as {@link forgetCompanyCopies},
 * after {@link lockCompanyCopies} and before the request's rows go.
 *
 * @param tx - The deletion's transaction.
 * @param requestId - The request.
 */
export async function forgetStaffCopiesNaming(
  tx: DatabaseTransaction,
  requestId: string,
): Promise<void> {
  await lockCompanyCopies(tx);
  const namedBy = tx
    .select({ id: request.companyId })
    .from(request)
    .where(
      or(
        inArray(
          request.id,
          tx
            .select({ id: requestEntry.requestId })
            .from(requestEntry)
            .where(eq(requestEntry.relatedRequestId, requestId)),
        ),
        inArray(
          request.id,
          tx
            .select({ id: requestLink.requestId })
            .from(requestLink)
            .where(eq(requestLink.otherRequestId, requestId)),
        ),
        inArray(
          request.id,
          tx
            .select({ id: requestLink.otherRequestId })
            .from(requestLink)
            .where(eq(requestLink.requestId, requestId)),
        ),
      ),
    );
  await tx
    .delete(companyCopy)
    .where(and(eq(companyCopy.kind, 'staff'), inArray(companyCopy.companyId, namedBy)));
}
