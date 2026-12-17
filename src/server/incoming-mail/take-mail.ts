/**
 * @file Taking one mail from the mailbox for replies (decision 0072): a reply
 * to an email about a request becomes a reply on it (or, for an email that
 * showed an internal note, a note), written as its person through the
 * services every reply goes through, so every rule of request work holds.
 * A mail is added only when it answers a reply address and comes from that
 * person's own account address. One that can't be added is refused, and its
 * person told why at that address (`queueReplyNotice`). One that answers no
 * reply address is held until its person confirms it, when they may raise
 * requests by email (`holdMail`, decision 0075); one a machine sent, any
 * other and one taken already are set aside without a word. Its files are uploaded as the person (`uploadAttachment`,
 * with every check of an upload on the page) once the reply's own checks
 * pass, so a refused reply uploads nothing, and claimed with the reply; a
 * file that can't be added is left out, and the uploads of a reply that
 * isn't added after all are discarded (`discardUploads`). Nothing about a
 * mail is logged.
 */
import { and, eq, isNotNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { company, incomingMail, request } from '@/db/schema';
import { mustSetUpMfa } from '@/lib/authz/mfa';
import { firstRow } from '@/lib/defined';
import {
  type IncomingMailOutcome,
  isAutomaticMail,
  type LeftOutFiles,
  leftOutFiles,
  type ReplyRefusal,
  replyTokenOf,
} from '@/lib/incoming-mail';

import { type Actor, loadActor } from '../actor';
import { discardUploads } from '../attachments';
import type { ServiceContext } from '../context';
import { isUniqueViolation, ServiceError } from '../errors';
import {
  addNote,
  findReplyAddress,
  type FoundReplyAddress,
  noteReplyAddressUsed,
  replyToRequest,
} from '../requests';
import holdMail, { mailHolder } from './hold-mail';
import { mailHashOf, mailTextOf, wasTaken } from './mail-text';
import uploadFilesAs from './mail-uploads';
import type { MailSource } from './mailbox';
import readMail, { type ReadMail } from './read-mail';
import { queueReplyNotice } from './reply-notices';

/** What became of a mail: added, refused (its person told), or set aside without a word. */
export type TakenMail = IncomingMailOutcome | 'ignored';

/**
 * Whether a request's company is deactivated: the services refuse a change
 * to its requests, and to someone at it they're out of sight altogether, so
 * the reason is found here, where it can be named.
 *
 * @param db - Database client.
 * @param requestId - The request.
 * @returns Whether it is; an internal request has no company.
 */
async function inDeactivatedCompany(
  db: DatabaseOrTransaction,
  requestId: string,
): Promise<boolean> {
  const [found] = await db
    .select({ id: request.id })
    .from(request)
    .innerJoin(company, eq(company.id, request.companyId))
    .where(and(eq(request.id, requestId), isNotNull(company.deactivatedAt)));
  return found !== undefined;
}

/**
 * Why a mail can't be added, from what's known before it's tried: who it's
 * from, the reply address, its size, and whether its person may use the app.
 *
 * @param actor - The person whose reply address it answers.
 * @param address - The reply address.
 * @param mail - What was read of it.
 * @param complete - Whether all of it was read (it isn't over the limit).
 * @returns The reason, or `null` when it may be tried.
 */
function refusalBeforeTrying(
  actor: Actor,
  address: FoundReplyAddress,
  mail: ReadMail,
  complete: boolean,
): ReplyRefusal | null {
  // Who it's from first: a mail from anyone else is never looked at further.
  if (mail.from === null || mail.from.toLowerCase() !== actor.email.toLowerCase()) {
    return 'otherSender';
  }
  if (address.expired) {
    return 'expired';
  }
  if (!complete) {
    return 'tooBig';
  }
  // Someone whose role needs MFA they haven't set up can't use the app, so can't reply either.
  if (mustSetUpMfa(actor)) {
    return 'mfaRequired';
  }
  return null;
}

/**
 * Why a service refused the reply, or `null` for an error that isn't a
 * refusal (a fault, which fails the job's run).
 *
 * @param error - What the service threw.
 * @returns The reason.
 */
function refusalOf(error: unknown): ReplyRefusal | null {
  if (error instanceof ZodError) {
    return 'tooLong';
  }
  if (!(error instanceof ServiceError)) {
    return null;
  }
  if (error.code === 'rate_limited') {
    return 'tooMany';
  }
  if (error.key === 'errors.companyDeactivated') {
    return 'companyDeactivated';
  }
  return error.code === 'not_found' || error.code === 'forbidden' ? 'cannotReply' : null;
}

/**
 * Refuses a mail: notes it, and tells its person why, in one transaction,
 * so a mail read again is never answered twice.
 *
 * @param ctx - Service context.
 * @param mailHash - The mail's hash.
 * @param address - The reply address it answered.
 * @param reason - Why it wasn't added.
 * @returns `refused`, or `ignored` when it was taken meanwhile.
 */
async function refuse(
  ctx: ServiceContext,
  mailHash: string,
  address: FoundReplyAddress,
  reason: ReplyRefusal,
): Promise<TakenMail> {
  try {
    await ctx.db.transaction(async (tx) => {
      await tx.insert(incomingMail).values({ mailHash, outcome: 'refused' });
      await queueReplyNotice(tx, {
        recipientId: address.userId,
        requestId: address.requestId,
        reason,
      });
    });
    return 'refused';
  } catch (error) {
    if (isUniqueViolation(error)) {
      return 'ignored';
    }
    throw error;
  }
}

/**
 * Whether a mail is worth downloading whole, from its start as read first
 * (`MAIL_HEAD_BYTES`): only when no machine sent it, and its headers name a
 * reply address that exists or its `From` line names an account that may
 * raise requests by email (`mailHolder`). Every other mail would be set aside
 * by `takeMail` anyway, so spam to the plain address is never downloaded past
 * its start.
 *
 * @param ctx - Service context.
 * @param head - The mail's start, as read first.
 * @param replyAddress - The reply address in use.
 * @returns Whether to download it whole and take it.
 */
export async function needsWholeMail(
  ctx: ServiceContext,
  head: MailSource,
  replyAddress: string,
): Promise<boolean> {
  const mail = await readMail(head.source).catch(() => null);
  if (!mail || isAutomaticMail(mail.headers)) {
    return false;
  }
  const token = replyTokenOf(mail, replyAddress, new URL(ctx.baseUrl).hostname);
  if (token !== null && (await findReplyAddress(ctx.db, token)) !== null) {
    return true;
  }
  return (await mailHolder(ctx, mail)) !== null;
}

/**
 * Takes one mail from the mailbox for replies: adds it to its request as a
 * reply or note by its person, refuses it with a notice to them, holds a
 * mail that answers no reply address until its person confirms it
 * (`holdMail`), or sets it aside. The mail's text is cut above the marker (`cutReply`), cleaned, and
 * written as Markdown that shows it as it was (`literalMarkdown`), so nothing
 * in it becomes formatting, HTML, a link a reply wouldn't make, or a mention.
 *
 * @param ctx - Service context.
 * @param read - The mail, as the mailbox read it.
 * @param replyAddress - The reply address in use.
 * @returns What became of it.
 * @throws {Error} A fault (the database, a bug): the mail stays in the mailbox for the next run.
 */
export default async function takeMail(
  ctx: ServiceContext,
  read: MailSource,
  replyAddress: string,
): Promise<TakenMail> {
  const mail = await readMail(read.source).catch(() => null);
  if (!mail || isAutomaticMail(mail.headers)) {
    return 'ignored';
  }
  const token = replyTokenOf(mail, replyAddress, new URL(ctx.baseUrl).hostname);
  const address = token === null ? null : await findReplyAddress(ctx.db, token);
  if (!address) {
    // No reply address: a mail to the plain address, held when its person may raise it.
    return holdMail(ctx, read, mail);
  }
  const mailHash = mailHashOf(address.id, mail, read.source);
  if (await wasTaken(ctx.db, mailHash)) {
    return 'ignored';
  }
  const actor = await loadActor(ctx.db, address.userId);
  // Nobody to tell: the account is gone, or deactivated and so told nothing.
  if (!actor || actor.deactivatedAt !== null) {
    return 'ignored';
  }
  const early =
    refusalBeforeTrying(actor, address, mail, read.complete) ??
    ((await inDeactivatedCompany(ctx.db, address.requestId)) ? 'companyDeactivated' : null);
  if (early) {
    return refuse(ctx, mailHash, address, early);
  }
  const written = mailTextOf(mail, new URL(ctx.baseUrl).host);
  if ('problem' in written) {
    // A reply of only files still needs a few words, as on the page.
    const reason =
      written.problem === 'empty' && mail.files.length > 0 ? 'onlyFiles' : written.problem;
    return refuse(ctx, mailHash, address, reason);
  }
  const { body } = written;
  // The uploads so far: discarded whenever the reply isn't stored, whatever stopped it.
  const uploads: string[] = [];
  let leftOut: LeftOutFiles | null = null;
  let outcome: 'added' | 'takenMeanwhile' | null = null;
  try {
    const options = {
      via: 'email' as const,
      /**
       * Uploads the mail's files as its person, once the service has checked the reply is
       * theirs to send: a refused one never costs their uploads, nor the app the work.
       *
       * @returns The uploads, for the reply to claim.
       */
      uploadFiles: async () => {
        const files = mail.files.map((file) => ({
          name: file.name,
          size: file.content.byteLength,
          /**
           * Gives the upload the file's bytes, all of which were read with the mail.
           *
           * @returns The bytes.
           */
          read: () => Promise.resolve(new Uint8Array(file.content)),
        }));
        leftOut = leftOutFiles(await uploadFilesAs(ctx, actor, files, uploads), mail.moreFiles);
        return [...uploads];
      },
      /**
       * Notes the mail as added, and the reply address as used, with the
       * reply; when files were left out of it, keeps their names for the
       * notice that tells its person, and queues it.
       *
       * @param tx - The reply's transaction.
       */
      onStored: async (tx: DatabaseTransaction) => {
        const noted = firstRow(
          await tx
            .insert(incomingMail)
            .values({ mailHash, outcome: 'added', leftOut })
            .returning({ id: incomingMail.id }),
          'the noted mail',
        );
        await noteReplyAddressUsed(tx, address.id);
        if (
          leftOut &&
          !(await queueReplyNotice(tx, {
            recipientId: address.userId,
            requestId: address.requestId,
            mailId: noted.id,
          }))
        ) {
          // Past the notices an hour: nobody will read the names, so they aren't kept.
          await tx.update(incomingMail).set({ leftOut: null }).where(eq(incomingMail.id, noted.id));
        }
      },
    };
    const input = { request: address.requestId, body };
    await (address.asNote
      ? addNote(ctx, actor, input, options)
      : replyToRequest(ctx, actor, input, options));
    outcome = 'added';
    return 'added';
  } catch (error) {
    // Added meanwhile, by a run that read it too.
    if (isUniqueViolation(error)) {
      outcome = 'takenMeanwhile';
      return 'ignored';
    }
    const reason = refusalOf(error);
    if (!reason) {
      throw error;
    }
    return await refuse(ctx, mailHash, address, reason);
  } finally {
    // Refused after the checks, a fault, or added by another run: its files would wait unsent.
    // Only another run's reply gives back the hits they counted, as that run counted its own; a
    // refusal or a fault keeps them, as an upload the page never sent does.
    if (outcome !== 'added') {
      await discardUploads(ctx, actor, uploads, {
        giveBackHits: outcome === 'takenMeanwhile',
      });
    }
  }
}
