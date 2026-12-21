/**
 * @file Notes the files of something that's deleted for good (decision
 * 0099), so the hourly `attachment-files` job deletes them from the storage
 * once their rows are gone.
 */
import { and, eq, isNull } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { deletedFile, requestAttachment } from '@/db/schema';

/**
 * Notes every file on a request's or a task's texts whose bytes are still in
 * the storage, removed ones not yet deleted included. Must run in the
 * transaction that deletes the request or the task, before it does: their
 * rows go with it, and a file without a row would stay in the storage for
 * good. The files aren't deleted here, since a transaction that's rolled back
 * could never bring them back.
 *
 * @param tx - The deletion's transaction, with the request or task locked.
 * @param parent - The request or the task.
 */
export default async function noteDeletedFiles(
  tx: DatabaseTransaction,
  parent: { requestId: string } | { taskId: string },
): Promise<void> {
  const files = await tx
    .select({ attachmentId: requestAttachment.id })
    .from(requestAttachment)
    .where(
      and(
        'requestId' in parent
          ? eq(requestAttachment.requestId, parent.requestId)
          : eq(requestAttachment.taskId, parent.taskId),
        isNull(requestAttachment.fileDeletedAt),
      ),
    );
  if (files.length > 0) {
    await tx.insert(deletedFile).values(files).onConflictDoNothing();
  }
}
