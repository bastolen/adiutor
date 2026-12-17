/**
 * @file Serving an attached file, once its reader is checked (decision
 * 0044): the file a sent, not removed row stands for ({@link sentAttachment},
 * which says what it's on, so the request's or the task's own rules decide
 * who reads it), read from the storage only when its bytes are
 * ({@link fileToServe}). And deleting a removed file's bytes
 * ({@link deleteRemovedFile}), which the `attachment-files` job retries.
 * Nothing here decides who may read or remove a file:
 * `src/server/attachment-access.ts` and each text's own service do.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { requestAttachment } from '@/db/schema';
import type { RangeRequest } from '@/lib/request/byte-range';
import { idSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { actingUserId } from '../signed-in-as';
import {
  attachmentKey,
  pageKey,
  previewKey,
  StorageError,
  type StoredFile,
  type StoredPart,
} from '../storage';
import { type AttachmentPlace, SENT_ATTACHMENT } from './claims';

/** A file a reader may download, as its route serves it. */
export interface AttachmentToServe {
  /** Its name, for the download. */
  name: string;
  /** The type it's served as. */
  contentType: string;
  /**
   * Reads its bytes from the storage, only once they're needed: a browser
   * whose copy is still the file needs only the checks.
   *
   * @returns The file, or `null` when the storage has none under its key.
   * @throws {StorageError} When the storage fails (not when the file is merely missing).
   */
  readFile(): Promise<StoredFile | null>;
  /**
   * Reads a part of its bytes, as a video that's played asks for one.
   *
   * @param range - The part.
   * @returns The part, or `null` when the storage has none under its key.
   * @throws {StorageError} When the storage fails.
   */
  readFilePart(range: RangeRequest): Promise<StoredPart | null>;
  /** Whether it has a preview (decision 0057). */
  hasPreview: boolean;
  /**
   * Reads its preview from the storage, only once it's needed.
   *
   * @returns The preview, or `null` when the storage has none under its key.
   * @throws {StorageError} When the storage fails (not when the preview is merely missing).
   */
  readPreview(): Promise<StoredFile | null>;
  /**
   * Reads a PDF's first page, drawn large for the viewer, only once it's needed.
   *
   * @returns The page, or `null` when the storage has none under its key.
   * @throws {StorageError} When the storage fails.
   */
  readPage(): Promise<StoredFile | null>;
}

/** A sent file that isn't removed, and the text it's on. */
export interface SentAttachment {
  /** Its ID. */
  id: string;
  /** Its name. */
  name: string;
  /** The type it's served as. */
  contentType: string;
  /** Whether it has a preview. */
  hasPreview: boolean;
  /** The text it's on: a request's or a task's. */
  place: AttachmentPlace;
}

/**
 * Finds a file that's sent and not removed: one that's unsent is nobody's
 * to download, and one that's removed is gone. Says nothing of who may read
 * it.
 *
 * @param db - Database client or transaction.
 * @param id - The attachment's ID, as the address gave it (unvalidated input is fine).
 * @returns The file and the text it's on, or `null` when there's no such file.
 */
export async function sentAttachment(
  db: DatabaseOrTransaction,
  id: string,
): Promise<SentAttachment | null> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return null;
  }
  const [row] = await db
    .select({
      id: requestAttachment.id,
      name: requestAttachment.name,
      contentType: requestAttachment.contentType,
      preview: requestAttachment.preview,
      requestId: requestAttachment.requestId,
      entryId: requestAttachment.entryId,
      taskId: requestAttachment.taskId,
      taskEntryId: requestAttachment.taskEntryId,
    })
    .from(requestAttachment)
    .where(
      and(
        eq(requestAttachment.id, parsed.data),
        SENT_ATTACHMENT,
        isNull(requestAttachment.removedAt),
      ),
    );
  if (!row) {
    return null;
  }
  let place: AttachmentPlace;
  if (row.requestId !== null) {
    place = { requestId: row.requestId, entryId: row.entryId };
  } else if (row.taskId !== null) {
    place = { taskId: row.taskId, taskEntryId: row.taskEntryId };
  } else {
    return null;
  }
  return {
    id: row.id,
    name: row.name,
    contentType: row.contentType,
    hasPreview: row.preview === 'drawn',
    place,
  };
}

/**
 * A file to download, for a reader its text's own rules let read it
 * ({@link sentAttachment} found it). The storage is read only when the
 * file's bytes are (`readFile`), or its preview's (`readPreview`): a preview
 * is read by whoever may read its file.
 *
 * @param ctx - Service context.
 * @param actor - The reader, whose share a storage that limits its reads holds them to.
 * @param file - The file.
 * @returns The file to serve.
 */
export function fileToServe(
  ctx: ServiceContext,
  actor: Actor,
  file: SentAttachment,
): AttachmentToServe {
  const { id } = file;
  // Whose reads these are, so a storage that limits its reads holds each person to their share.
  const reader = actingUserId(actor);
  /**
   * Reads one of the file's keys from the storage.
   *
   * @param key - The file's key, or its preview's.
   * @param missing - What the log says when the storage has nothing there, or `null` for
   *   something that may well be missing (a PDF's page drawn before pages were).
   * @returns What's stored there, or `null` when nothing is (or no storage is chosen).
   */
  const read = async (key: string, missing: string | null): Promise<StoredFile | null> => {
    const storage = ctx.storage ? await ctx.storage() : null;
    const stored = storage ? await storage.get(key, reader) : null;
    if (!stored && missing) {
      // A row without its file: a storage that changed, or files not backed up with the database.
      // eslint-disable-next-line no-console -- The ID only: it names no one.
      console.warn(missing, id);
    }
    return stored;
  };
  return {
    name: file.name,
    contentType: file.contentType,
    hasPreview: file.hasPreview,
    /**
     * Reads the file's bytes from the storage.
     *
     * @returns The file, or `null` when the storage has none.
     */
    readFile: () => read(attachmentKey(id), 'An attachment has no file in the storage:'),
    /**
     * Reads a part of the file's bytes from the storage.
     *
     * @param range - The part.
     * @returns The part, or `null` when the storage has none (or none is chosen).
     */
    readFilePart: async (range) => {
      const storage = ctx.storage ? await ctx.storage() : null;
      const part = storage ? await storage.getPart(attachmentKey(id), range, reader) : null;
      if (!part) {
        // eslint-disable-next-line no-console -- The ID only: it names no one.
        console.warn('An attachment has no file in the storage:', id);
      }
      return part;
    },
    /**
     * Reads the preview's bytes from the storage.
     *
     * @returns The preview, or `null` when the storage has none.
     */
    readPreview: () => read(previewKey(id), 'An attachment’s preview has no file in the storage:'),
    /**
     * Reads a PDF's large first page from the storage.
     *
     * @returns The page, or `null` when the storage has none (a PDF drawn before pages were).
     */
    readPage: () => read(pageKey(id), null),
  };
}

/**
 * Deletes a removed file's bytes, its preview and a PDF's large page, and
 * notes that they're gone. A storage that fails leaves them for the `attachment-files` job,
 * which tries again.
 *
 * @param ctx - Service context.
 * @param id - The removed file.
 */
export async function deleteRemovedFile(ctx: ServiceContext, id: string): Promise<void> {
  try {
    const storage = ctx.storage ? await ctx.storage() : null;
    if (!storage) {
      return;
    }
    await storage.session(async (shared) => {
      await shared.delete(attachmentKey(id));
      await shared.delete(previewKey(id));
      await shared.delete(pageKey(id));
    });
    await ctx.db
      .update(requestAttachment)
      .set({ fileDeletedAt: sql`now()` })
      .where(eq(requestAttachment.id, id));
  } catch (error) {
    // The kind only, as the storage's own reply may say more than it should.
    // eslint-disable-next-line no-console -- The job tries again; the log says why it had to.
    console.error(
      "A removed attachment's file could not be deleted yet:",
      error instanceof StorageError ? error.failure : 'failed',
    );
  }
}
