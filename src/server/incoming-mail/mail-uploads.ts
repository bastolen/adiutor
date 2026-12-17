/**
 * @file Uploads a mail's files as its person, with every rule of an upload
 * on the page (`uploadAttachment`): for a reply by email when it's added,
 * and for a held mail (decision 0075) when its person confirms it. A file
 * the rules refuse is left out with why, for its person to be told; a fault
 * stops the rest.
 */
import type { LeftOutFile, LeftOutWhy } from '@/lib/incoming-mail';
import { MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';

import type { Actor } from '../actor';
import { uploadAttachment } from '../attachment-access';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';

/** A file to upload. */
export interface FileToUpload {
  /** Its name, as the mail gave it. */
  name: string;
  /** Its size, in bytes. */
  size: number;
  /**
   * Reads its bytes, once the upload's checks that need no reading passed;
   * `null` when they can't be read.
   */
  read: () => Promise<Uint8Array<ArrayBuffer> | null>;
  /** Whether its bytes were gone when they were read (a held file the storage no longer has). */
  lost?: () => boolean;
}

/**
 * Why the upload service refused a file, as its person is told; `null` for
 * a fault.
 *
 * @param error - What the service threw.
 * @returns Why it was left out, or `null`.
 */
function leftOutOf(error: unknown): LeftOutWhy | null {
  if (!(error instanceof ServiceError)) {
    return null;
  }
  switch (error.key) {
    case 'errors.attachments.off':
      return { reason: 'off' };
    case 'errors.attachments.typeNotAllowed':
      return { reason: 'type' };
    case 'errors.attachments.notItsType':
    case 'errors.attachments.incomplete':
      return { reason: 'notItsType' };
    case 'errors.attachments.tooLarge': {
      // The service always names the largest a file may be; without it, it's a fault of ours.
      const maximum = Number(error.values?.maximum);
      return Number.isFinite(maximum) ? { reason: 'tooLarge', maximum } : null;
    }
    case 'errors.attachments.empty':
      return { reason: 'empty' };
    default:
      // The hourly and daily limits, and uploads under way on the page at the same time.
      return error.code === 'rate_limited' ? { reason: 'limit' } : null;
  }
}

/**
 * Uploads files as their person, one after another, up to as many as a text
 * may have, adding each upload's ID to `ids` as it's made, so whoever calls
 * it can discard them when the text isn't stored after all, even after a
 * fault.
 *
 * @param ctx - Service context.
 * @param actor - The person they're uploaded as.
 * @param files - The files, in the order the mail holds them.
 * @param ids - Where the uploads' IDs go.
 * @returns The files left out, with why.
 * @throws {Error} A fault (the storage, the database): the uploads so far are in `ids`.
 */
export default async function uploadFilesAs(
  ctx: ServiceContext,
  actor: Actor,
  files: readonly FileToUpload[],
  ids: string[],
): Promise<LeftOutFile[]> {
  const leftOut: LeftOutFile[] = [];
  /**
   * Uploads one file, or notes why it was left out.
   *
   * @param file - The file.
   */
  const upload = async (file: FileToUpload) => {
    if (ids.length >= MAX_ATTACHMENTS_PER_TEXT) {
      leftOut.push({ name: file.name, reason: 'tooMany' });
      return;
    }
    try {
      const uploaded = await uploadAttachment(ctx, actor, {
        name: file.name,
        size: file.size,
        read: file.read,
      });
      ids.push(uploaded.id);
    } catch (error) {
      const left = file.lost?.() ? { reason: 'lost' as const } : leftOutOf(error);
      if (!left) {
        throw error;
      }
      leftOut.push({ name: file.name, ...left });
    }
  };
  for (const file of files) {
    // One after another: each is held in memory while it's checked, as on the page.
    // eslint-disable-next-line no-await-in-loop -- See above.
    await upload(file);
  }
  return leftOut;
}
