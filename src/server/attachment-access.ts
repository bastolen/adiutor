/**
 * @file Who may upload a file and who reads one (decisions 0044 and 0089),
 * for the upload route and the download routes: the attachments module
 * stores and serves files (`src/server/attachments/`), and the service of
 * the text a file is on, a request's or a task's, decides who reads it, so
 * this asks them. It sits above them all, as the attachments module never
 * imports what uses it, and the requests and the tasks never import each
 * other.
 */
import type { Actor } from './actor';
import {
  type AttachmentToServe,
  fileToServe,
  sentAttachment,
  storeUpload,
  type UploadedAttachment,
} from './attachments';
import type { ServiceContext } from './context';
import { mayAttachToRequests, mayReadRequestFile } from './requests';
import { mayAttachToTasks, mayReadTaskFile } from './tasks';

/**
 * Uploads a file, for a text that will be sent with it: for whoever may
 * write requests somewhere (`mayAttachToRequests`) or comment on a
 * project's tasks (`mayAttachToTasks`); each text's service checks its own
 * permission when it claims the file. Everything else about
 * an upload, its checks and limits, is `storeUpload`'s.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - The upload.
 * @param input.name - The file's name, as the browser sent it.
 * @param input.size - Its size in bytes, as the browser announced it.
 * @param input.read - Reads the file: its bytes, or `null` when they didn't all arrive.
 * @returns The uploaded file.
 * @throws {ServiceError} `conflict` while attaching is off, `forbidden` for
 *   someone who can't write a text that takes files anywhere, `invalid` for
 *   a name, size or bytes that aren't allowed or a file that came
 *   incomplete, `rate_limited` past the limits.
 * @throws {StorageError} When the storage fails; the row stays unfinished.
 */
export async function uploadAttachment(
  ctx: ServiceContext,
  actor: Actor,
  input: { name: string; size: number; read: () => Promise<Uint8Array<ArrayBuffer> | null> },
): Promise<UploadedAttachment> {
  return storeUpload(
    ctx,
    actor,
    input,
    async () => (await mayAttachToRequests(ctx, actor)) || mayAttachToTasks(ctx, actor),
  );
}

/**
 * A file to download, for a reader who may read the text it's on, as that
 * text's service decides (`mayReadRequestFile`, `mayReadTaskFile`). An unsent file is nobody's
 * to download, a removed one is gone, and anything the reader may not read
 * is missing too, so nothing says it exists. The checks come first, and the
 * storage is read only when the file's bytes are, or its preview's: a
 * preview is read by whoever may read its file.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param id - The attachment's ID, as the address gave it.
 * @returns The file, or `null` when there's none for this reader.
 */
export async function loadAttachment(
  ctx: ServiceContext,
  actor: Actor,
  id: string,
): Promise<AttachmentToServe | null> {
  const file = await sentAttachment(ctx.db, id);
  if (!file) {
    return null;
  }
  const { place } = file;
  const mayRead =
    'requestId' in place
      ? await mayReadRequestFile(ctx.db, actor, place)
      : await mayReadTaskFile(ctx.db, actor, place);
  if (!mayRead) {
    return null;
  }
  return fileToServe(ctx, actor, file);
}
