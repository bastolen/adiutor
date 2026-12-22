/**
 * @file Downloads a part of a copy of a company's data (decision 0102). The
 * rights, the confirmation and the 7 days are checked for every download;
 * then the ZIP is written while it's sent, one file at a time from the
 * storage, so no copy of anyone's files is ever stored and a large copy takes
 * little memory. A file that was removed from its text since the copy was
 * made is left out; one the storage no longer has is named in
 * `left-out.txt`; and a storage that fails breaks the download off, so
 * nobody takes half a copy for a whole one.
 */
import { Readable } from 'node:stream';

import { and, asc, eq, gt, sql } from 'drizzle-orm';
import { ZipFile } from 'yazl';

import { companyCopy, companyCopyEntry, requestAttachment } from '@/db/schema';
import { needsRecentConfirmation } from '@/lib/authz/mfa';
import { idSchema } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { attachmentKey, type FileStorage, StorageError } from '../storage';
import { copyPermission } from './copies';

/** The file that names what couldn't be read. */
const LEFT_OUT = 'left-out';

/**
 * How hard the attached files are compressed: a little, since most are
 * images, videos and documents that hardly get smaller. Never not at all: a
 * file stored as it is, whose size follows it, can't be unpacked by every
 * program.
 */
const FILE_COMPRESSION = 1;

/** How hard the texts are compressed: the usual level of a ZIP. */
const TEXT_COMPRESSION = 6;

/** One file of a part: its path, and where its bytes come from. */
interface PartFile {
  /** Its path in the ZIP. */
  path: string;
  /** The copy's rows it's made of, in order: several for a text that grew, one for a file. */
  rows: string[];
  /** The attached file, or `null` for a text. */
  attachmentId: string | null;
}

/** A part of a copy, ready to be sent. */
export interface CopyDownload {
  /** The name it's saved under. */
  filename: string;
  /**
   * Writes the ZIP.
   *
   * @param signal - Stops it, and the storage's read, when the browser goes away.
   * @returns The ZIP's bytes, made as they're read.
   */
  stream(signal: AbortSignal): ReadableStream<Uint8Array>;
}

/**
 * Loads what a part holds, in the order it's written: the texts that share a
 * path as one file, and no attached file that was removed since.
 *
 * @param ctx - Service context.
 * @param copyId - The copy.
 * @param part - The part.
 * @returns The files.
 */
async function loadPart(ctx: ServiceContext, copyId: string, part: number): Promise<PartFile[]> {
  const rows = await ctx.db
    .select({
      id: companyCopyEntry.id,
      path: companyCopyEntry.path,
      attachmentId: companyCopyEntry.attachmentId,
      removedAt: requestAttachment.removedAt,
    })
    .from(companyCopyEntry)
    .leftJoin(requestAttachment, eq(requestAttachment.id, companyCopyEntry.attachmentId))
    .where(and(eq(companyCopyEntry.copyId, copyId), eq(companyCopyEntry.part, part)))
    .orderBy(asc(companyCopyEntry.id));
  const files = new Map<string, PartFile>();
  rows
    .filter((row) => row.removedAt === null)
    .forEach(({ id, path, attachmentId }) => {
      const file = files.get(path) ?? { path, rows: [], attachmentId };
      file.rows.push(id);
      files.set(path, file);
    });
  return [...files.values()];
}

/**
 * Reads a file's texts, one row at a time.
 *
 * @param ctx - Service context.
 * @param ids - The rows, in order.
 * @yields {Buffer} Each row's text.
 * @throws {ServiceError} `not_found` when the copy was thrown away meanwhile, which breaks the
 *   download off.
 */
async function* readTexts(ctx: ServiceContext, ids: readonly string[]): AsyncGenerator<Buffer> {
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop -- One after the other: they're one file.
    const [row] = await ctx.db
      .select({ content: companyCopyEntry.content })
      .from(companyCopyEntry)
      .where(eq(companyCopyEntry.id, id));
    if (!row) {
      throw notFoundError();
    }
    yield Buffer.from(row.content ?? '');
  }
}

/**
 * Reads an attached file, if it's still there to be read.
 *
 * @param ctx - Service context.
 * @param storage - Where the attached files are; `null` when none is set up.
 * @param id - The copy's row that names it.
 * @param reader - Who it's read for (their ID), so a storage that shares out its reads counts it as theirs.
 * @returns The file, `null` when the storage doesn't have it, or `'removed'` when it was removed
 *   from its text since the download started.
 * @throws {ServiceError} `not_found` when the copy was thrown away meanwhile, which breaks the
 *   download off.
 * @throws {StorageError} When the storage fails.
 */
async function openAttachment(
  ctx: ServiceContext,
  storage: FileStorage | null,
  id: string,
  reader: string,
): Promise<Readable | 'removed' | null> {
  const [row] = await ctx.db
    .select({ attachmentId: requestAttachment.id, removedAt: requestAttachment.removedAt })
    .from(companyCopyEntry)
    .innerJoin(requestAttachment, eq(requestAttachment.id, companyCopyEntry.attachmentId))
    .where(eq(companyCopyEntry.id, id));
  if (!row) {
    throw notFoundError();
  }
  if (row.removedAt !== null) {
    return 'removed';
  }
  const stored = await storage?.get(attachmentKey(row.attachmentId), reader);
  return stored ? Readable.fromWeb(stored.body as Parameters<typeof Readable.fromWeb>[0]) : null;
}

/**
 * Adds a file to the ZIP and waits until all of it has been read, so the
 * next one is only opened then.
 *
 * @param zip - The ZIP.
 * @param file - The file's bytes.
 * @param path - Its path in the ZIP.
 * @param compressionLevel - How hard it's compressed.
 * @param signal - Stops it.
 */
async function addFile(
  zip: ZipFile,
  file: Readable,
  path: string,
  compressionLevel: number,
  signal: AbortSignal,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    /** Stops reading, which ends the storage's read too. */
    const stop = () => {
      file.destroy();
      reject(signal.reason instanceof Error ? signal.reason : new Error('The download stopped.'));
    };
    if (signal.aborted) {
      stop();
      return;
    }
    signal.addEventListener('abort', stop, { once: true });
    file.once('error', reject);
    file.once('end', () => {
      signal.removeEventListener('abort', stop);
      resolve();
    });
    zip.addReadStream(file, path, { compressionLevel });
  });
}

/**
 * Writes a part's files into a ZIP, one after the other.
 *
 * @param ctx - Service context.
 * @param storage - Where the attached files are; `null` when none is set up.
 * @param part - What to write.
 * @param part.files - The files.
 * @param part.leftOut - The path of the list of files the storage doesn't have.
 * @param part.reader - Who downloads it (their ID).
 * @param zip - The ZIP.
 * @param signal - Stops it.
 */
async function writePart(
  ctx: ServiceContext,
  storage: FileStorage | null,
  part: { files: readonly PartFile[]; leftOut: string; reader: string },
  zip: ZipFile,
  signal: AbortSignal,
): Promise<void> {
  const leftOut: string[] = [];
  for (const { path, rows, attachmentId } of part.files) {
    const [first = ''] = rows;
    if (attachmentId === null) {
      // eslint-disable-next-line no-await-in-loop -- One file at a time keeps the memory small.
      await addFile(zip, Readable.from(readTexts(ctx, rows)), path, TEXT_COMPRESSION, signal);
    } else {
      // eslint-disable-next-line no-await-in-loop -- See above; and one storage read at a time.
      const file = await openAttachment(ctx, storage, first, part.reader);
      if (file === null) {
        leftOut.push(path);
      } else if (file !== 'removed') {
        // eslint-disable-next-line no-await-in-loop -- See above.
        await addFile(zip, file, path, FILE_COMPRESSION, signal);
      }
    }
  }
  if (leftOut.length > 0) {
    zip.addBuffer(Buffer.from(`${leftOut.join('\n')}\n`), part.leftOut);
  }
  zip.end();
}

/**
 * Opens a part of a copy for downloading, and records that it was.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:copy`, for the staff's copy also
 *   `company:copy-staff`, and a confirmation with their second step from the last 15 minutes.
 * @param input - What to download.
 * @param input.company - The company's ID or URL name.
 * @param input.copy - The copy's ID.
 * @param input.part - The part, from 1, as the address has it.
 * @returns The part's name, and how to write it.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found` (also for a copy
 *   that isn't ready, is over, is another company's, or is the staff's for someone without
 *   `company:copy-staff`), `forbidden`, `confirmation_required`,
 *   `rate_limited` past `RATE_LIMITS.companyCopyDownloadsPerUser`.
 */
export default async function openCompanyCopy(
  ctx: ServiceContext,
  actor: Actor,
  input: { company: string; copy: string; part: string },
): Promise<CopyDownload> {
  assertNotSignedInAs(actor);
  const access = await getCompanyAccess(ctx.db, actor, input.company);
  assertPermission(access.permissions, 'company:copy');
  const copyId = idSchema.safeParse(input.copy);
  const part = /^[1-9]\d{0,5}$/.test(input.part) ? Number(input.part) : 0;
  if (!copyId.success || part === 0) {
    throw notFoundError();
  }
  const [copy] = await ctx.db
    .select({
      id: companyCopy.id,
      kind: companyCopy.kind,
      parts: companyCopy.parts,
      createdAt: companyCopy.createdAt,
    })
    .from(companyCopy)
    .where(
      and(
        eq(companyCopy.id, copyId.data),
        eq(companyCopy.companyId, access.company.id),
        eq(companyCopy.state, 'ready'),
        gt(companyCopy.endsAt, sql`now()`),
      ),
    );
  // The staff's copy is "not found" for a company's Admin, as it's never on their list.
  if (!copy || part > copy.parts || !access.permissions.has(copyPermission(copy.kind))) {
    throw notFoundError();
  }
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.companyCopy.confirmationRequired');
  }
  await assertRateLimit(
    ctx,
    `company-copy-download:user:${actor.id}`,
    RATE_LIMITS.companyCopyDownloadsPerUser,
  );
  const files = await loadPart(ctx, copy.id, part);
  const storage = (await ctx.storage?.()) ?? null;
  if (!storage && files.some(({ attachmentId }) => attachmentId !== null)) {
    throw new StorageError('not_set_up');
  }
  await recordEvent(ctx, {
    action: 'company_copy_downloaded',
    actorUserId: actor.id,
    targetUserId: null,
    companyId: access.company.id,
    details: { part, kind: copy.kind },
  });

  const day = copy.createdAt.toISOString().slice(0, 10);
  const name =
    copy.kind === 'staff' ? `${access.company.slug}-staff-${day}` : `${access.company.slug}-${day}`;
  // Each part its own list, since people unpack the parts into one folder.
  const leftOut = copy.parts === 1 ? `${LEFT_OUT}.txt` : `${LEFT_OUT}-${part}.txt`;
  return {
    filename: copy.parts === 1 ? `${name}.zip` : `${name}-${part}-${copy.parts}.zip`,
    /**
     * Writes the ZIP (see {@link CopyDownload}).
     *
     * @param signal - Stops it.
     * @returns Its bytes.
     */
    stream(signal) {
      const zip = new ZipFile();
      const output = zip.outputStream as Readable;
      const stopped = new AbortController();
      // The reader going away, or the ZIP breaking, stops the storage's read as well.
      output.once('close', () => stopped.abort());
      zip.once('error', (error: Error) => output.destroy(error));
      signal.addEventListener('abort', () => output.destroy(), { once: true });
      if (signal.aborted) {
        output.destroy();
      }
      writePart(ctx, storage, { files, leftOut, reader: actor.id }, zip, stopped.signal).catch(
        (error: unknown) => {
          if (!stopped.signal.aborted) {
            // eslint-disable-next-line no-console -- What kind of failure only, never a name or a path.
            console.error(
              'A copy of a company’s data broke off:',
              error instanceof StorageError ? error.failure : 'not readable',
            );
            output.destroy(error instanceof Error ? error : new Error('Not readable.'));
          }
        },
      );
      return Readable.toWeb(output) as ReadableStream<Uint8Array>;
    },
  };
}
