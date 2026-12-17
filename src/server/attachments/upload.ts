/**
 * @file Uploading a file to attach to a text (decision 0044): one file at a
 * time, before the text is sent. The file's name, type and size and the
 * uploader's limits are checked before it's read, its bytes against its type
 * after; its row is stored first, the file is written to the storage, and
 * the row is marked uploaded, so no file is ever in storage without a row
 * the cleanup job can find. A small preview is drawn from the bytes the
 * upload holds and kept next to the file (decision 0057). The upload is
 * unsent until the text it's sent with claims it (`claimAttachments`).
 * Uploads for a text that won't be sent after all are discarded whole
 * (`discardUploads`). Who may upload at all is the caller's to say
 * (`uploadAttachment` in `src/server/attachment-access.ts`), as it depends
 * on what they may write.
 */
import { and, eq, gt, inArray, isNull, not, or, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { requestAttachment } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import {
  type AttachmentPreviewKind,
  type AttachmentPreviewState,
  attachmentTypeOf,
  cleanAttachmentName,
  matchesAttachmentKind,
  UPLOADS_AT_ONCE,
} from '@/lib/requests';
import { maxFileBytes } from '@/lib/storage';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, ServiceError } from '../errors';
import { drawAndStorePreview, drawsFromFile } from '../previews';
import { assertRateLimit, RATE_LIMITS, releaseRateLimitHit } from '../rate-limit';
import { readSettings } from '../settings';
import { actingUserId, signedInAsWork } from '../signed-in-as';
import {
  attachmentKey,
  attachmentLimitMb,
  type FileStorage,
  pageKey,
  previewKey,
  StorageError,
} from '../storage';
import { ownUnsentUploads } from './claims';

/**
 * The most one person may upload in 24 hours, sent or not, in bytes: room
 * for twenty screen recordings at the largest size, few enough that one
 * account can't fill the storage.
 */
export const DAILY_UPLOAD_BYTES = 1000 * 1000 * 1000;

/** What attaching needs now: a storage, and the largest file. */
export interface AttachmentsOn {
  /** The storage files go to. */
  storage: FileStorage;
  /** The largest file, in megabytes. */
  maxFileMb: number;
}

/** A file that was uploaded, for the picker and the text it's sent with. */
export interface UploadedAttachment {
  /** Its ID, which the form sends with the text. */
  id: string;
  /** Its name, cleaned. */
  name: string;
  /** Its size in bytes. */
  size: number;
  /** The type it's stored and served as. */
  contentType: string;
  /** Whether its preview was drawn. */
  preview: boolean;
}

/**
 * Whether people can attach files now: "People can attach files" is on in
 * Settings, and a storage is chosen (by Settings or the server's
 * environment, which can also turn attachments off).
 *
 * @param ctx - Service context.
 * @returns The storage and the largest file, or `null` while attaching is off.
 */
export async function attachmentsOn(ctx: ServiceContext): Promise<AttachmentsOn | null> {
  const [storage, settings] = await Promise.all([
    ctx.storage ? ctx.storage() : null,
    readSettings(ctx.db, ['attachments.enabled']),
  ]);
  if (!storage || !settings['attachments.enabled']) {
    return null;
  }
  return { storage, maxFileMb: await attachmentLimitMb(ctx.db) };
}

/**
 * The uploads under way on this server, by the person who is really acting:
 * with each holding its whole file in memory, one person can't hold many.
 */
const uploadsUnderWay = new Map<string, number>();

/**
 * How much someone uploaded in the last 24 hours: what they uploaded
 * themselves, and what they uploaded while signed in as someone else
 * (counted for them, as every limit of request work is). Uploads still under
 * way count with the size they said.
 *
 * @param db - Database client or transaction.
 * @param acting - The person who is really acting (`actingUserId`).
 * @returns The bytes.
 */
async function uploadedToday(db: DatabaseOrTransaction, acting: string): Promise<number> {
  const [row] = await db
    .select({ bytes: sql<string>`coalesce(sum(${requestAttachment.size}), 0)` })
    .from(requestAttachment)
    .where(
      and(
        gt(requestAttachment.createdAt, sql`now() - interval '24 hours'`),
        or(
          eq(requestAttachment.signedInAsStaffId, acting),
          and(eq(requestAttachment.uploadedBy, acting), not(requestAttachment.signedInAs)),
        ),
      ),
    );
  return Number(row?.bytes ?? 0);
}

/**
 * Stores the row of an upload that's starting, once the day's total allows
 * its size. One person's uploads take turns at this (a lock on them for the
 * transaction), so uploads side by side can't pass the total together.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param file - The file as it was announced.
 * @param file.name - Its name, cleaned.
 * @param file.contentType - The type it's stored as.
 * @param file.size - Its size in bytes, as the browser said.
 * @returns The row's ID.
 * @throws {ServiceError} `rate_limited` past `DAILY_UPLOAD_BYTES`.
 */
async function startUpload(
  ctx: ServiceContext,
  actor: Actor,
  file: { name: string; contentType: string; size: number },
): Promise<string> {
  const acting = actingUserId(actor);
  return ctx.db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`attachment-upload:${acting}`}, 0))`,
    );
    if ((await uploadedToday(tx, acting)) + file.size > DAILY_UPLOAD_BYTES) {
      throw new ServiceError('rate_limited', 'errors.attachments.dailyTotal');
    }
    return firstRow(
      await tx
        .insert(requestAttachment)
        .values({ uploadedBy: actor.id, ...signedInAsWork(actor), ...file })
        .returning({ id: requestAttachment.id }),
      'the attachment',
    ).id;
  });
}

/**
 * Takes back the row of an upload whose file was never stored.
 *
 * @param ctx - Service context.
 * @param id - The row.
 */
async function abandonUpload(ctx: ServiceContext, id: string): Promise<void> {
  // If this fails too, the job purges the unfinished row after an hour.
  await ctx.db
    .delete(requestAttachment)
    .where(eq(requestAttachment.id, id))
    .catch(() => {});
}

/**
 * Draws an upload's preview from the bytes it holds, and says where it
 * stands for its row.
 *
 * @param storage - Where the file is kept.
 * @param file - The upload.
 * @param file.id - Its row's ID.
 * @param file.kind - The kind of preview its type has.
 * @param file.bytes - The file.
 * @returns `drawn`; `none` for a file that can't be drawn or a kind that keeps its icon; `null`
 *   for a video (its frame comes from the browser) and for a preview that wasn't drawn or stored
 *   (the previews job draws it later).
 */
async function previewAtUpload(
  storage: FileStorage,
  file: { id: string; kind: AttachmentPreviewKind | null; bytes: Uint8Array },
): Promise<AttachmentPreviewState | null> {
  if (file.kind === null) {
    return 'none';
  }
  if (!drawsFromFile(file.kind)) {
    return null;
  }
  const outcome = await drawAndStorePreview(storage, {
    id: file.id,
    kind: file.kind,
    bytes: file.bytes,
    whenBusy: 'skip',
  });
  return outcome === 'drawn' || outcome === 'none' ? outcome : null;
}

/**
 * The key of the hourly limit on someone's uploads.
 *
 * @param acting - Who is really uploading (`actingUserId`).
 * @returns The key.
 */
function uploadLimitKey(acting: string): string {
  return `attachment-upload:user:${acting}`;
}

/**
 * Stores an upload, for a text that will be sent with it, for someone the
 * caller has found may write a text that takes files (`mayUpload`; each
 * text's service checks its own permission when it claims the file), also
 * while a staff member is signed in as them, which the row records.
 *
 * Everything that can be refused cheaply is, before a byte of the file is
 * read: attaching off, someone who may not upload, a name, type or size
 * that isn't allowed, the hourly limit (which every such attempt counts
 * towards), more than `UPLOADS_AT_ONCE` at once, and the day's total. Only
 * then is the file read (`read`) and checked against its type. Its row is
 * stored before the file, and marked uploaded after, so no file is ever in
 * storage without a row; a storage that fails leaves the row unfinished for
 * the cleanup job, which deletes whatever the storage may have kept. Between
 * the two, the file's preview is drawn and stored, when its kind has one
 * drawn from the file; one that can't be drawn or stored, or that finds this
 * server busy drawing others, never fails the upload.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - The upload.
 * @param input.name - The file's name, as the browser sent it.
 * @param input.size - Its size in bytes, as the browser announced it.
 * @param input.read - Reads the file: its bytes, or `null` when they didn't all arrive.
 * @param mayUpload - Whether the actor may write a text that takes files anywhere, asked once
 *   attaching is found on.
 * @returns The uploaded file.
 * @throws {ServiceError} `conflict` while attaching is off, `forbidden` for
 *   someone who may not upload, `invalid` for a name, size or bytes that
 *   aren't allowed or a file that came incomplete, `rate_limited` past the
 *   limits.
 * @throws {StorageError} When the storage fails; the row stays unfinished.
 */
export async function storeUpload(
  ctx: ServiceContext,
  actor: Actor,
  input: { name: string; size: number; read: () => Promise<Uint8Array<ArrayBuffer> | null> },
  mayUpload: () => Promise<boolean>,
): Promise<UploadedAttachment> {
  const on = await attachmentsOn(ctx);
  if (!on) {
    throw new ServiceError('conflict', 'errors.attachments.off');
  }
  if (!(await mayUpload())) {
    throw forbiddenError();
  }
  const name = cleanAttachmentName(input.name);
  const type = name ? attachmentTypeOf(name) : null;
  if (!name || !type) {
    throw new ServiceError('invalid', 'errors.attachments.typeNotAllowed');
  }
  const { size } = input;
  if (size === 0) {
    throw new ServiceError('invalid', 'errors.attachments.empty');
  }
  if (size > maxFileBytes(on.maxFileMb)) {
    throw new ServiceError('invalid', 'errors.attachments.tooLarge', { maximum: on.maxFileMb });
  }
  const acting = actingUserId(actor);
  await assertRateLimit(ctx, uploadLimitKey(acting), RATE_LIMITS.attachmentUploadsPerUser);
  const underWay = uploadsUnderWay.get(acting) ?? 0;
  if (underWay >= UPLOADS_AT_ONCE) {
    throw new ServiceError('rate_limited', 'errors.attachments.tooManyAtOnce', {
      maximum: UPLOADS_AT_ONCE,
    });
  }
  uploadsUnderWay.set(acting, underWay + 1);
  try {
    const id = await startUpload(ctx, actor, { name, contentType: type.contentType, size });
    const bytes = await input.read();
    if (!bytes || bytes.byteLength !== size) {
      await abandonUpload(ctx, id);
      throw new ServiceError('invalid', 'errors.attachments.incomplete');
    }
    if (!matchesAttachmentKind(type.check, bytes)) {
      await abandonUpload(ctx, id);
      throw new ServiceError('invalid', 'errors.attachments.notItsType');
    }
    // A storage that fails may still have kept the file (a timeout after it stored it): the row
    // stays unfinished, and the cleanup job deletes both after an hour.
    await on.storage.put(attachmentKey(id), bytes, type.contentType);
    const preview = await previewAtUpload(on.storage, { id, kind: type.preview, bytes });
    const uploaded = await ctx.db
      .update(requestAttachment)
      .set({ uploadedAt: sql`now()`, preview })
      .where(and(eq(requestAttachment.id, id), isNull(requestAttachment.uploadedAt)))
      .returning({ id: requestAttachment.id });
    if (uploaded.length === 0) {
      throw new ServiceError('conflict', 'errors.attachments.unavailable', { name });
    }
    return { id, name, size, contentType: type.contentType, preview: preview === 'drawn' };
  } finally {
    const left = (uploadsUnderWay.get(acting) ?? 1) - 1;
    if (left > 0) {
      uploadsUnderWay.set(acting, left);
    } else {
      uploadsUnderWay.delete(acting);
    }
  }
}

/**
 * Discards uploads for a text that won't be sent with them after all (a
 * reply by email that wasn't added): the actor's own unsent ones
 * (`ownUnsentUploads`), their files and previews first, then their rows, so
 * nothing waits unsent and the day's total no longer counts them. The hits
 * they counted against the hourly limit stay, as for an upload the page
 * never sent, unless the text was stored after all by a run that uploaded
 * the same files (`giveBackHits`). Never fails: what it couldn't discard,
 * the cleanup job purges as it does any unsent upload.
 *
 * @param ctx - Service context.
 * @param actor - Who uploaded them.
 * @param ids - The uploads.
 * @param options - What else goes back.
 * @param options.giveBackHits - Whether the hits they counted against the hourly limit go back.
 */
export async function discardUploads(
  ctx: ServiceContext,
  actor: Actor,
  ids: readonly string[],
  options: { giveBackHits: boolean },
): Promise<void> {
  if (ids.length === 0) {
    return;
  }
  try {
    const storage = ctx.storage ? await ctx.storage() : null;
    // Without the storage its files can't go, so their rows stay for the cleanup job to find.
    if (!storage) {
      return;
    }
    const unsent = and(inArray(requestAttachment.id, [...ids]), ownUnsentUploads(actor));
    const rows = await ctx.db
      .select({ id: requestAttachment.id })
      .from(requestAttachment)
      .where(unsent);
    if (rows.length === 0) {
      return;
    }
    // The files first, as the cleanup job does: a row left behind is found again, a file never.
    await storage.session(async (shared) => {
      for (const row of rows) {
        // eslint-disable-next-line no-await-in-loop -- one connection, one file at a time
        await shared.delete(attachmentKey(row.id));
        // eslint-disable-next-line no-await-in-loop -- See above.
        await shared.delete(previewKey(row.id));
        // eslint-disable-next-line no-await-in-loop -- See above.
        await shared.delete(pageKey(row.id));
      }
    });
    const discarded = await ctx.db
      .delete(requestAttachment)
      .where(
        and(
          unsent,
          inArray(
            requestAttachment.id,
            rows.map((row) => row.id),
          ),
        ),
      )
      .returning({ id: requestAttachment.id });
    if (options.giveBackHits) {
      const key = uploadLimitKey(actingUserId(actor));
      // One hit back for each: every give-back is one update of its own, so none is lost.
      await Promise.all(discarded.map(() => releaseRateLimitHit(ctx, key)));
    }
  } catch (error) {
    // The kind only, as the storage's own reply may say more than it should.
    // eslint-disable-next-line no-console -- The cleanup job purges them; the log says why it must.
    console.error(
      'Unsent uploads could not be discarded yet:',
      error instanceof StorageError ? error.failure : 'failed',
    );
  }
}
