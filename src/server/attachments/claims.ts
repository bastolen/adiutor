/**
 * @file Claiming uploads for a text (decision 0044), a request's or a
 * task's (decision 0089): the files someone uploaded while writing are sent
 * with the text, in the transaction that stores it. Only the uploader's own finished uploads that no text has
 * claimed yet, from the last 24 hours, can be claimed; anything else refuses
 * the whole text, which then stores nothing. Also the conditions that tell
 * a sent file from an unsent one, which the jobs share.
 */
import { and, count, eq, gt, inArray, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { requestAttachment } from '@/db/schema';
import { defined } from '@/lib/defined';
import { MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';
import { idSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';

/**
 * The files sent with a text: claimed by a request's or a task's. Written as
 * `request_attachment_undrawn_idx` has it, so the previews job's query uses it.
 */
export const SENT_ATTACHMENT: SQL = defined(
  or(isNotNull(requestAttachment.requestId), isNotNull(requestAttachment.taskId)),
  'the condition of a sent file',
);

/**
 * The files no text has claimed yet: uploaded (or being uploaded) and
 * waiting. Written as `request_attachment_unsent_idx` has it, so the cleanup
 * job's query uses it.
 */
export const UNSENT_ATTACHMENT: SQL = defined(
  and(isNull(requestAttachment.requestId), isNull(requestAttachment.taskId)),
  'the condition of an unsent file',
);

/**
 * The text a file is on: a request's description (`entryId` `null`), reply
 * or note, or a task's description (`taskEntryId` `null`) or comment.
 */
export type AttachmentPlace =
  | {
      /** Its request. */
      requestId: string;
      /** Its reply or note, or `null` for the request's description. */
      entryId: string | null;
    }
  | {
      /** Its task. */
      taskId: string;
      /** Its comment, or `null` for the task's description. */
      taskEntryId: string | null;
    };

/**
 * The condition on `request_attachment` for the files on a text.
 *
 * @param place - The text.
 * @returns The condition.
 */
function onText(place: AttachmentPlace): SQL | undefined {
  if ('taskId' in place) {
    return and(
      eq(requestAttachment.taskId, place.taskId),
      place.taskEntryId === null
        ? isNull(requestAttachment.taskEntryId)
        : eq(requestAttachment.taskEntryId, place.taskEntryId),
    );
  }
  return and(
    eq(requestAttachment.requestId, place.requestId),
    place.entryId === null
      ? isNull(requestAttachment.entryId)
      : eq(requestAttachment.entryId, place.entryId),
  );
}

/**
 * How long an upload waits for the text it's sent with, as an SQL interval.
 * The cleanup job purges unsent uploads an hour after this.
 */
const UNSENT_FOR = sql`interval '24 hours'`;

/**
 * The uploads that are an actor's own to send: uploaded by them, by the same
 * staff member signed in as them if one was (so a file uploaded while signed
 * in as someone isn't theirs alone), finished, unsent and no older than 24
 * hours. A video's frame is taken under the same rule (`setVideoFrame`).
 *
 * @param actor - The acting user.
 * @returns The condition on `request_attachment`.
 */
export function ownUnsentUploads(actor: Actor) {
  const work = signedInAsWork(actor);
  return and(
    UNSENT_ATTACHMENT,
    isNotNull(requestAttachment.uploadedAt),
    gt(requestAttachment.createdAt, sql`now() - ${UNSENT_FOR}`),
    eq(requestAttachment.uploadedBy, actor.id),
    eq(requestAttachment.signedInAs, work.signedInAs),
    work.signedInAsStaffId === null
      ? isNull(requestAttachment.signedInAsStaffId)
      : eq(requestAttachment.signedInAsStaffId, work.signedInAsStaffId),
  );
}

/**
 * The refusal for more files on a text than it may have.
 *
 * @returns The error.
 */
function tooManyError(): ServiceError {
  return new ServiceError('invalid', 'errors.attachments.tooMany', {
    maximum: MAX_ATTACHMENTS_PER_TEXT,
  });
}

/**
 * Sends uploads with a text ({@link AttachmentPlace}). Call it in the
 * transaction that stores the text, once the text's row is there, after the
 * request's or the task's row is locked (attachments come after it in the
 * lock order). The text's own service has
 * checked that the actor may write it; this checks that each file is theirs
 * to send ({@link ownUnsentUploads}).
 *
 * @param tx - The transaction that stores the text.
 * @param actor - The acting user.
 * @param place - The text the files go with.
 * @param ids - The uploads' IDs, as the form sent them (repeats count once).
 * @returns How many files were sent with it.
 * @throws {ServiceError} `invalid` past `MAX_ATTACHMENTS_PER_TEXT` files on
 *   the text, counting those it has; `conflict` for a file that can't be
 *   sent (gone, expired, sent already, or not the actor's), named when it's
 *   one of the actor's own.
 */
export async function claimAttachments(
  tx: DatabaseTransaction,
  actor: Actor,
  place: AttachmentPlace,
  ids: readonly string[],
): Promise<number> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) {
    return 0;
  }
  if (wanted.length > MAX_ATTACHMENTS_PER_TEXT) {
    throw tooManyError();
  }
  if (!wanted.every((id) => idSchema.safeParse(id).success)) {
    throw new ServiceError('conflict', 'errors.attachments.someUnavailable');
  }
  const ofText = and(onText(place), isNull(requestAttachment.removedAt));
  const [had] = await tx.select({ files: count() }).from(requestAttachment).where(ofText);
  if ((had?.files ?? 0) + wanted.length > MAX_ATTACHMENTS_PER_TEXT) {
    throw tooManyError();
  }

  const claimed = await tx
    .update(requestAttachment)
    .set(
      'taskId' in place
        ? { taskId: place.taskId, taskEntryId: place.taskEntryId }
        : { requestId: place.requestId, entryId: place.entryId },
    )
    .where(and(inArray(requestAttachment.id, wanted), ownUnsentUploads(actor)))
    .returning({ id: requestAttachment.id });
  if (claimed.length === wanted.length) {
    return claimed.length;
  }
  const sent = new Set(claimed.map((row) => row.id));
  // Named only when it's the actor's own upload, so nothing tells of someone else's file.
  const [own] = await tx
    .select({ name: requestAttachment.name })
    .from(requestAttachment)
    .where(
      and(
        inArray(
          requestAttachment.id,
          wanted.filter((id) => !sent.has(id)),
        ),
        eq(requestAttachment.uploadedBy, actor.id),
      ),
    )
    .limit(1);
  throw own
    ? new ServiceError('conflict', 'errors.attachments.unavailable', { name: own.name })
    : new ServiceError('conflict', 'errors.attachments.someUnavailable');
}
