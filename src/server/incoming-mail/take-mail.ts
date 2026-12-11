/**
 * @file Taking one mail from the mailbox for replies (decision 0072): a reply
 * to an email about a request becomes a reply on it (or, for an email that
 * showed an internal note, a note), written as its person through the
 * services every reply goes through, so every rule of request work holds.
 * A mail is added only when it answers a reply address and comes from that
 * person's own account address. One that can't be added is refused, and its
 * person told why at that address (`queueReplyNotice`); one a machine sent,
 * one that answers no reply address and one taken already are set aside
 * without a word. Nothing about a mail is logged.
 */
import { createHash } from 'node:crypto';

import { and, eq, isNotNull } from 'drizzle-orm';
import { ZodError } from 'zod';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { company, incomingMail, request } from '@/db/schema';
import { mustSetUpMfa } from '@/lib/authz/mfa';
import {
  cutReply,
  holdsEmailLinks,
  type IncomingMailOutcome,
  isAutomaticMail,
  literalMarkdown,
  type ReplyRefusal,
  replyTokenOf,
} from '@/lib/incoming-mail';
import { REQUEST_TEXT_MAX_LENGTH } from '@/lib/input-rules';
import { cleanMultilineText } from '@/lib/requests';

import { type Actor, loadActor } from '../actor';
import type { ServiceContext } from '../context';
import { isUniqueViolation, ServiceError } from '../errors';
import {
  addNote,
  findReplyAddress,
  type FoundReplyAddress,
  noteReplyAddressUsed,
  replyToRequest,
} from '../requests';
import type { MailSource } from './mailbox';
import readMail, { type ReadMail } from './read-mail';
import { queueReplyNotice } from './reply-notices';

/**
 * The longest text of a mail that's looked through for a reply, in
 * characters: a reply and the email it quotes are far shorter, and a longer
 * text would only cost the job time. One that's longer is refused as too long.
 */
const MAIL_TEXT_MAX_LENGTH = 1_000_000;

/** What became of a mail: added, refused (its person told), or set aside without a word. */
export type TakenMail = IncomingMailOutcome | 'ignored';

/**
 * The hash a mail is known by: the reply address's ID with the mail's
 * `Message-ID`, or with the whole mail when it has none.
 *
 * @param addressId - The reply address it answers.
 * @param mail - What was read of it.
 * @param source - Its source.
 * @returns The SHA-256 hash, in hex.
 */
function mailHashOf(addressId: string, mail: ReadMail, source: Buffer): string {
  const hash = createHash('sha256').update(addressId).update('\n');
  return (
    mail.messageId === null ? hash.update(source) : hash.update(mail.messageId.toLowerCase())
  ).digest('hex');
}

/**
 * Whether a mail was taken already: added or refused.
 *
 * @param db - Database client.
 * @param mailHash - The mail's hash.
 * @returns Whether it was.
 */
async function wasTaken(db: DatabaseOrTransaction, mailHash: string): Promise<boolean> {
  const [found] = await db
    .select({ id: incomingMail.id })
    .from(incomingMail)
    .where(eq(incomingMail.mailHash, mailHash));
  return found !== undefined;
}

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
 * (`MAIL_HEAD_BYTES`): only when its headers name a reply address that
 * exists, and no machine sent it. Every other mail would be set aside by
 * `takeMail` anyway, so a mail to the plain address, spam included, is never
 * downloaded past its start.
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
  return token !== null && (await findReplyAddress(ctx.db, token)) !== null;
}

/**
 * Takes one mail from the mailbox for replies: adds it to its request as a
 * reply or note by its person, refuses it with a notice to them, or sets it
 * aside. The mail's text is cut above the marker (`cutReply`), cleaned, and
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
    return 'ignored';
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
  if (mail.text.length > MAIL_TEXT_MAX_LENGTH) {
    return refuse(ctx, mailHash, address, 'tooLong');
  }
  const text = cleanMultilineText(cutReply(mail.text));
  if (text === '') {
    return refuse(ctx, mailHash, address, 'empty');
  }
  if (text.length > REQUEST_TEXT_MAX_LENGTH) {
    return refuse(ctx, mailHash, address, 'tooLong');
  }
  if (holdsEmailLinks(text, new URL(ctx.baseUrl).host)) {
    return refuse(ctx, mailHash, address, 'holdsEmail');
  }
  const body = literalMarkdown(text);
  if (body.length > REQUEST_TEXT_MAX_LENGTH) {
    return refuse(ctx, mailHash, address, 'tooLong');
  }
  const options = {
    via: 'email' as const,
    /**
     * Notes the mail as added, and the reply address as used, with the reply.
     *
     * @param tx - The reply's transaction.
     */
    onStored: async (tx: DatabaseTransaction) => {
      await tx.insert(incomingMail).values({ mailHash, outcome: 'added' });
      await noteReplyAddressUsed(tx, address.id);
    },
  };
  const input = { request: address.requestId, body };
  try {
    await (address.asNote
      ? addNote(ctx, actor, input, options)
      : replyToRequest(ctx, actor, input, options));
    return 'added';
  } catch (error) {
    // Added meanwhile, by a run that read it too.
    if (isUniqueViolation(error)) {
      return 'ignored';
    }
    const reason = refusalOf(error);
    if (!reason) {
      throw error;
    }
    return refuse(ctx, mailHash, address, reason);
  }
}
