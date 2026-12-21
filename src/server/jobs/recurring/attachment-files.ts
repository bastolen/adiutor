/**
 * @file The hourly job that keeps the attachments' storage to what's used
 * (decision 0044): it purges the files uploaded but never sent with a text
 * (after 25 hours, an hour past the day a text may still claim them, or as
 * soon as the uploader's account is gone) and uploads that never finished
 * (after an hour), and deletes the files of removed attachments that
 * couldn't be deleted when they were removed, and the files of held mails
 * (decision 0075) once the mail was confirmed, expired or deleted, or left
 * unfinished for an hour, and the files of requests and tasks that were
 * deleted for good (decision 0099). Each file is deleted before its row is (or is
 * marked deleted), so a run that stops halfway leaves nothing a later run
 * can't find. It does nothing while no storage is
 * chosen, or while it isn't set up (a folder without its marker: a server
 * started without its volume); turning attachments off in Settings doesn't
 * stop it.
 */
import { and, asc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';

import { deletedFile, heldMail, heldMailFile, requestAttachment } from '@/db/schema';

import { UNSENT_ATTACHMENT } from '../../attachments';
import { attachmentKey, type FileStorage, heldFileKey, pageKey, previewKey } from '../../storage';
import { defineRecurringJob } from '../define';

/** How many rows are read at a time. */
const CHUNK_ROWS = 100;

/** Unsent files past this are purged: an hour past the day a text may claim them. */
const UNSENT = sql`now() - interval '25 hours'`;

/** Uploads, and held mails, still unfinished past this are purged. */
const UNFINISHED = sql`now() - interval '1 hour'`;

/**
 * Files of what was deleted for good are left alone until this long after:
 * a preview that was being drawn at that moment would otherwise be stored
 * after its file was cleared away, with nothing left that finds it.
 */
const DELETED = sql`now() - interval '10 minutes'`;

/** The rows of unsent files to purge. */
const PURGEABLE = and(
  UNSENT_ATTACHMENT,
  or(
    lt(requestAttachment.createdAt, UNSENT),
    isNull(requestAttachment.uploadedBy),
    and(isNull(requestAttachment.uploadedAt), lt(requestAttachment.createdAt, UNFINISHED)),
  ),
);

/**
 * The held files whose mail was confirmed, expired or deleted, or left
 * unfinished an hour ago by a run that stopped: never uploaded from here now.
 * A mail still being held counts only by its age, since ending its link
 * doesn't stop the run writing its files.
 */
const HELD_DONE = or(
  isNull(heldMail.id),
  and(
    isNotNull(heldMail.heldAt),
    or(isNotNull(heldMail.usedAt), lt(heldMail.expiresAt, sql`now()`)),
  ),
  and(isNull(heldMail.heldAt), lt(heldMail.createdAt, UNFINISHED)),
);

/** The rows of removed files whose bytes are still in storage. */
const REMOVED_KEPT = and(
  isNotNull(requestAttachment.removedAt),
  isNull(requestAttachment.fileDeletedAt),
);

/**
 * Deletes a file, its preview and a PDF's large page, on the job's connection.
 *
 * @param storage - The storage, in the job's session.
 * @param id - The attachment.
 */
async function deleteFiles(storage: FileStorage, id: string): Promise<void> {
  await storage.delete(attachmentKey(id));
  await storage.delete(previewKey(id));
  await storage.delete(pageKey(id));
}

export default defineRecurringJob({
  name: 'attachment-files',
  schedule: '25 * * * *',
  /**
   * Purges the unsent and unfinished uploads, then deletes removed files
   * still in storage, then the files of held mails that are done, then
   * those of requests and tasks deleted for good, until there are none left or the deadline comes, on one storage connection.
   *
   * @param ctx - Service context: the database and the storage.
   * @param options - The run's options.
   * @param options.deadline - When to stop starting new work.
   * @returns How many uploads were purged, and how many removed, held and deleted requests' and
   *   tasks' files deleted.
   */
  run: async (ctx, { deadline }) => {
    const storage = ctx.storage ? await ctx.storage() : null;
    if (!storage) {
      return { summary: { unsentFiles: 0, removedFiles: 0, heldFiles: 0, deletedFiles: 0 } };
    }
    const { purged, removedFiles, heldFiles, deletedFiles } = await storage.session(
      async (shared) => {
        // A folder that isn't Adiutor's: not a place to delete files from, or to mark them deleted.
        if (!(await shared.isSetUp())) {
          return { purged: 0, removedFiles: 0, heldFiles: 0, deletedFiles: 0 };
        }
        let count = 0;
        let full = true;
        while (full && Date.now() < deadline.getTime()) {
          // eslint-disable-next-line no-await-in-loop -- a chunk at a time, until the deadline
          const rows = await ctx.db
            .select({ id: requestAttachment.id })
            .from(requestAttachment)
            .where(PURGEABLE)
            .orderBy(asc(requestAttachment.createdAt))
            .limit(CHUNK_ROWS);
          full = rows.length === CHUNK_ROWS;
          for (const row of rows) {
            if (Date.now() >= deadline.getTime()) {
              break;
            }
            // The file first: a row left behind is found again; a file without one never is.
            // eslint-disable-next-line no-await-in-loop -- one connection, one file at a time
            await deleteFiles(shared, row.id);
            // Checked again: a text may have claimed it just now (it can't once it's purgeable).
            // eslint-disable-next-line no-await-in-loop -- one row at a time, after its file
            const deleted = await ctx.db
              .delete(requestAttachment)
              .where(and(eq(requestAttachment.id, row.id), UNSENT_ATTACHMENT))
              .returning({ id: requestAttachment.id });
            count += deleted.length;
          }
        }
        let removedCount = 0;
        full = true;
        while (full && Date.now() < deadline.getTime()) {
          // eslint-disable-next-line no-await-in-loop -- a chunk at a time, until the deadline
          const rows = await ctx.db
            .select({ id: requestAttachment.id })
            .from(requestAttachment)
            .where(REMOVED_KEPT)
            .orderBy(asc(requestAttachment.removedAt))
            .limit(CHUNK_ROWS);
          full = rows.length === CHUNK_ROWS;
          for (const row of rows) {
            if (Date.now() >= deadline.getTime()) {
              break;
            }
            // eslint-disable-next-line no-await-in-loop -- one connection, one file at a time
            await deleteFiles(shared, row.id);
            // eslint-disable-next-line no-await-in-loop -- one row at a time, after its file
            await ctx.db
              .update(requestAttachment)
              .set({ fileDeletedAt: sql`now()` })
              .where(eq(requestAttachment.id, row.id));
            removedCount += 1;
          }
        }
        let heldCount = 0;
        full = true;
        while (full && Date.now() < deadline.getTime()) {
          // eslint-disable-next-line no-await-in-loop -- a chunk at a time, until the deadline
          const rows = await ctx.db
            .select({ id: heldMailFile.id })
            .from(heldMailFile)
            .leftJoin(heldMail, eq(heldMail.id, heldMailFile.heldMailId))
            .where(HELD_DONE)
            .orderBy(asc(heldMailFile.createdAt))
            .limit(CHUNK_ROWS);
          full = rows.length === CHUNK_ROWS;
          for (const row of rows) {
            if (Date.now() >= deadline.getTime()) {
              break;
            }
            // eslint-disable-next-line no-await-in-loop -- one connection, one file at a time
            await shared.delete(heldFileKey(row.id));
            // eslint-disable-next-line no-await-in-loop -- one row at a time, after its file
            await ctx.db.delete(heldMailFile).where(eq(heldMailFile.id, row.id));
            heldCount += 1;
          }
        }
        let deletedCount = 0;
        full = true;
        while (full && Date.now() < deadline.getTime()) {
          // eslint-disable-next-line no-await-in-loop -- a chunk at a time, until the deadline
          const rows = await ctx.db
            .select({ id: deletedFile.id, attachmentId: deletedFile.attachmentId })
            .from(deletedFile)
            .where(lt(deletedFile.createdAt, DELETED))
            .orderBy(asc(deletedFile.createdAt))
            .limit(CHUNK_ROWS);
          full = rows.length === CHUNK_ROWS;
          for (const row of rows) {
            if (Date.now() >= deadline.getTime()) {
              break;
            }
            // eslint-disable-next-line no-await-in-loop -- one connection, one file at a time
            await deleteFiles(shared, row.attachmentId);
            // eslint-disable-next-line no-await-in-loop -- one row at a time, after its file
            await ctx.db.delete(deletedFile).where(eq(deletedFile.id, row.id));
            deletedCount += 1;
          }
        }
        return {
          purged: count,
          removedFiles: removedCount,
          heldFiles: heldCount,
          deletedFiles: deletedCount,
        };
      },
    );
    return { summary: { unsentFiles: purged, removedFiles, heldFiles, deletedFiles } };
  },
});
