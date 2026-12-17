/**
 * @file Holding a mail to the plain support address until its person
 * confirms it (decision 0075). A mail that answers no reply address, from
 * the address of an account that may raise requests in a company, is kept
 * with what the request would be raised from, or, when its subject names a
 * request they may reply to (`AD-1234`), what the reply would say. An email
 * with a link goes to that account's own address; nothing is raised or added
 * until its person presses the button on the link's page
 * (`confirmHeldMail`), since anyone can write any `From` line. Its files are
 * kept apart in the storage (`heldFileKey`), never uploaded until then, so a
 * faked mail costs its person none of their uploads, and each file's row is
 * stored before the file is written, so none is ever in the storage without
 * one. Only people at a company raise requests by email: a staff
 * member's mail, and anyone else's, is set aside without a word, and so is a
 * mail past the ones held for one person an hour. Nothing about a mail is
 * logged.
 */
import { and, eq, gt, inArray, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { heldMail, heldMailFile, incomingMail, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import {
  HELD_MAIL_DAYS,
  type HeldMailProblem,
  heldTitle,
  type LeftOutFile,
  leftOutFiles,
  subjectRequestNumber,
} from '@/lib/incoming-mail';
import { attachmentTypeOf, cleanAttachmentName, MAX_ATTACHMENTS_PER_TEXT } from '@/lib/requests';
import { maxFileBytes } from '@/lib/storage';

import { type Actor, loadActor } from '../actor';
import { attachmentsOn, DAILY_UPLOAD_BYTES } from '../attachments';
import type { ServiceContext } from '../context';
import { isUniqueViolation } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import { heldMailJob, queueJob } from '../queue';
import { hitRateLimit, RATE_LIMITS } from '../rate-limit';
import { listRequestCompanies, replyableRequest, type RequestCompany } from '../requests';
import { type FileStorage, heldFileKey } from '../storage';
import { mailHashOf, mailTextOf, wasTaken } from './mail-text';
import type { MailSource } from './mailbox';
import type { MailFile, ReadMail } from './read-mail';

/** What a mail becomes here: held, or set aside without a word. */
export type HeldOutcome = 'held' | 'ignored';

/** Someone who may raise requests by email, and where. */
export interface MailHolder {
  /** The account the mail's `From` line names. */
  actor: Actor;
  /** The active companies they may raise requests in, by name. */
  companies: RequestCompany[];
}

/**
 * Whose a mail to the plain address is, when they may raise requests by
 * email: its one `From` line names an active account, not on the staff, that
 * may raise requests in at least one active company (an Admin or Client).
 * That an account's address is on a mail proves nothing; it only decides
 * whom the email that asks goes to.
 *
 * @param ctx - Service context.
 * @param mail - The mail, as read.
 * @returns The account and its companies, or `null` for anyone else.
 */
export async function mailHolder(
  ctx: ServiceContext,
  mail: Pick<ReadMail, 'from'>,
): Promise<MailHolder | null> {
  if (mail.from === null) {
    return null;
  }
  // Addresses are stored in lowercase.
  const [found] = await ctx.db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, mail.from.toLowerCase()));
  const actor = found ? await loadActor(ctx.db, found.id) : null;
  if (!actor || actor.deactivatedAt !== null || actor.platformRole !== null) {
    return null;
  }
  const companies = (await listRequestCompanies(ctx, actor)).filter(({ canRaise }) => canRaise);
  return companies.length > 0 ? { actor, companies } : null;
}

/**
 * The request a mail's subject names (`subjectRequestNumber`), when its
 * person may reply to it now: the mail is then held as a reply to it. A
 * number they may not reply to (another company's request, one they can't
 * see, a deactivated company's) names nothing, so the mail is held as a new
 * request, with its subject as the title, and nothing tells whether that
 * request exists.
 *
 * @param ctx - Service context.
 * @param actor - The mail's person.
 * @param subject - The mail's subject, as it came.
 * @returns The request's ID, or `null` when the mail is held as a new request.
 */
async function namedRequest(
  ctx: ServiceContext,
  actor: Actor,
  subject: string | null,
): Promise<string | null> {
  const number = subjectRequestNumber(subject, await getRequestPrefix(ctx.db));
  return number === null
    ? null
    : ((await replyableRequest(ctx, actor, String(number)))?.id ?? null);
}

/** A file kept with a held mail, and the type it was kept as. */
interface KeptFile {
  /** The file. */
  file: MailFile;
  /** Its type's content type, as the storage is told. */
  contentType: string;
}

/**
 * Splits a mail's files into those kept until it's confirmed and those left
 * out, by the checks of an upload that need no reading: attaching is on, a
 * type by its name, not empty, not too large, and no more than a text may
 * have. The rest of an upload's checks (its bytes, its person's limits) run
 * when it's confirmed.
 *
 * @param ctx - Service context.
 * @param files - The mail's files, in order.
 * @returns The files kept, the storage they go to, and those left out.
 */
async function sortFiles(
  ctx: ServiceContext,
  files: readonly MailFile[],
): Promise<{ kept: KeptFile[]; storage: FileStorage | null; leftOut: LeftOutFile[] }> {
  const on = files.length > 0 ? await attachmentsOn(ctx) : null;
  const kept: KeptFile[] = [];
  const leftOut: LeftOutFile[] = [];
  for (const file of files) {
    const name = cleanAttachmentName(file.name);
    const type = name ? attachmentTypeOf(name) : null;
    const size = file.content.byteLength;
    if (!on) {
      leftOut.push({ name: file.name, reason: 'off' });
    } else if (!type) {
      leftOut.push({ name: file.name, reason: 'type' });
    } else if (size === 0) {
      leftOut.push({ name: file.name, reason: 'empty' });
    } else if (size > maxFileBytes(on.maxFileMb)) {
      leftOut.push({ name: file.name, reason: 'tooLarge', maximum: on.maxFileMb });
    } else if (kept.length >= MAX_ATTACHMENTS_PER_TEXT) {
      leftOut.push({ name: file.name, reason: 'tooMany' });
    } else {
      kept.push({ file, contentType: type.contentType });
    }
  }
  return { kept, storage: on?.storage ?? null, leftOut };
}

/**
 * Leaves out the kept files past the bytes a person's held mails may keep in
 * 24 hours, the same total as their uploads (`DAILY_UPLOAD_BYTES`), so a
 * faked `From` line fills the storage no faster than its person could. Held
 * files count until their mail is confirmed: then they're uploads, counted
 * as those. Runs in the transaction that keeps them, one mail of the person's
 * at a time.
 *
 * @param tx - The transaction that keeps them.
 * @param userId - The held mail's person.
 * @param kept - The files that passed every other check.
 * @returns The files that fit, and those left out.
 */
async function withinDailyTotal(
  tx: DatabaseOrTransaction,
  userId: string,
  kept: readonly KeptFile[],
): Promise<{ fits: KeptFile[]; over: LeftOutFile[] }> {
  if (kept.length === 0) {
    return { fits: [], over: [] };
  }
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`held-mail:${userId}`}, 0))`,
  );
  const [row] = await tx
    .select({ bytes: sql<string>`coalesce(sum(${heldMailFile.size}), 0)` })
    .from(heldMailFile)
    .innerJoin(heldMail, eq(heldMail.id, heldMailFile.heldMailId))
    .where(
      and(eq(heldMail.userId, userId), gt(heldMail.createdAt, sql`now() - interval '24 hours'`)),
    );
  let total = Number(row?.bytes ?? 0);
  const fits: KeptFile[] = [];
  const over: LeftOutFile[] = [];
  for (const file of kept) {
    const size = file.file.content.byteLength;
    if (total + size > DAILY_UPLOAD_BYTES) {
      over.push({ name: file.file.name, reason: 'limit' });
    } else {
      total += size;
      fits.push(file);
    }
  }
  return { fits, over };
}

/**
 * Deletes a hold that didn't finish: its files from the storage (all of
 * them, since a write that failed may still have been kept), the rows of
 * those that are gone, and the mail. Never throws, so the reason the hold
 * failed is the one reported; whatever it can't delete, the hourly jobs do.
 *
 * @param ctx - Service context.
 * @param storage - The storage the files were written to; `null` when none were kept.
 * @param heldId - The unfinished held mail.
 * @param files - Its files' rows.
 */
async function discardUnfinished(
  ctx: ServiceContext,
  storage: FileStorage | null,
  heldId: string,
  files: readonly { id: string }[],
): Promise<void> {
  try {
    const deleted = await Promise.all(
      files.map(({ id }) =>
        (storage ? storage.delete(heldFileKey(id)) : Promise.resolve()).then(
          () => id,
          () => null,
        ),
      ),
    );
    const gone = deleted.filter((id) => id !== null);
    if (gone.length > 0) {
      await ctx.db.delete(heldMailFile).where(inArray(heldMailFile.id, gone));
    }
    await ctx.db.delete(heldMail).where(eq(heldMail.id, heldId));
  } catch {
    // The hourly jobs delete what's left: see above.
  }
}

/**
 * Holds a mail to the plain address until its person confirms it, in three
 * steps, as an upload is stored. First, in one transaction, what the request
 * would be raised from (or, when its subject names a request they may reply
 * to, what the reply would say) and its files' rows, within their daily
 * total; then the files, to the storage; then, in a second transaction, the
 * mail noted taken (`held`), the held mail marked held (`heldAt`) and the
 * email that asks its person queued (`held-mail`). A mail that can't be
 * raised as it is (too big, no text, too long, holding an email's links) is
 * held too, without its files, for its page to say why. A step that fails
 * deletes what was written so far (`discardUnfinished`) and the mail is tried
 * again, as it is when the held mail was deleted or its link ended while its
 * files were written; a run that stops midway leaves an unfinished mail for
 * the hourly jobs to delete.
 *
 * @param ctx - Service context.
 * @param read - The mail, as the mailbox read it.
 * @param mail - The mail, as read.
 * @returns `held`, or `ignored` when nobody may raise it, it was held already, or past the
 *   mails held for its person an hour.
 * @throws {Error} A fault (the database, the storage): the mail stays in the mailbox for the
 *   next run.
 */
export default async function holdMail(
  ctx: ServiceContext,
  read: MailSource,
  mail: ReadMail,
): Promise<HeldOutcome> {
  const holder = await mailHolder(ctx, mail);
  if (!holder) {
    return 'ignored';
  }
  const { actor } = holder;
  const mailHash = mailHashOf(`held:${actor.id}`, mail, read.source);
  if (await wasTaken(ctx.db, mailHash)) {
    return 'ignored';
  }
  const hit = await hitRateLimit(ctx, `held-mail:user:${actor.id}`, RATE_LIMITS.heldMailsPerUser);
  if (!hit.allowed) {
    return 'ignored';
  }
  const requestId = await namedRequest(ctx, actor, mail.subject);
  const written = read.complete
    ? mailTextOf(mail, new URL(ctx.baseUrl).host)
    : { problem: 'tooBig' as const };
  const problem: HeldMailProblem | null = 'problem' in written ? written.problem : null;
  const title = heldTitle(
    mail.subject,
    'text' in written ? written.text : mail.text.slice(0, 1000),
  );
  // A mail that can't be raised keeps no files: its page only says why.
  const { kept, storage, leftOut } =
    problem === null ? await sortFiles(ctx, mail.files) : { kept: [], storage: null, leftOut: [] };
  // First the mail and its files' rows, so no file is ever in the storage without a row; it
  // counts as held only once its files are written (`heldAt`).
  const { heldId, files } = await ctx.db.transaction(async (tx) => {
    const { fits, over } = await withinDailyTotal(tx, actor.id, kept);
    const held = firstRow(
      await tx
        .insert(heldMail)
        .values({
          userId: actor.id,
          kind: requestId === null ? 'request' : 'reply',
          requestId,
          title,
          body: 'body' in written ? written.body : null,
          problem,
          leftOut: problem === null ? leftOutFiles([...leftOut, ...over], mail.moreFiles) : null,
          expiresAt: sql`now() + make_interval(days => ${HELD_MAIL_DAYS})`,
        })
        .returning({ id: heldMail.id }),
      'the held mail',
    );
    const rows =
      storage && fits.length > 0
        ? await tx
            .insert(heldMailFile)
            .values(
              fits.map(({ file }, position) => ({
                heldMailId: held.id,
                name: file.name,
                size: file.content.byteLength,
                position,
              })),
            )
            .returning({ id: heldMailFile.id, position: heldMailFile.position })
        : [];
    return {
      heldId: held.id,
      files: rows.map((row) => ({ id: row.id, kept: fits[row.position] })),
    };
  });
  try {
    for (const file of files) {
      if (!storage || !file.kept) {
        throw new Error('A held file has no place in its mail.');
      }
      // One after another: each is written before the next.
      // eslint-disable-next-line no-await-in-loop -- See above.
      await storage.put(
        heldFileKey(file.id),
        new Uint8Array(file.kept.file.content),
        file.kept.contentType,
      );
    }
    await ctx.db.transaction(async (tx) => {
      await tx.insert(incomingMail).values({ mailHash, outcome: 'held' });
      const marked = await tx
        .update(heldMail)
        .set({ heldAt: sql`now()` })
        .where(and(eq(heldMail.id, heldId), gt(heldMail.expiresAt, sql`now()`)))
        .returning({ id: heldMail.id });
      if (marked.length === 0) {
        // Deleted (its account or request, or an hourly job) or its link ended (a sign-out
        // everywhere) while its files were written: the next run reads the mail afresh.
        throw new Error('A held mail ended while its files were written.');
      }
      await queueJob(tx, heldMailJob, { heldMailId: heldId });
    });
  } catch (error) {
    // Not held: what was written so far belongs to nobody. Anything this leaves, the hourly
    // jobs delete (`expired-sign-in-data` the unfinished mail, `attachment-files` its files).
    await discardUnfinished(ctx, storage, heldId, files);
    // Held meanwhile, by a run that read it too.
    if (isUniqueViolation(error)) {
      return 'ignored';
    }
    throw error;
  }
  return 'held';
}
