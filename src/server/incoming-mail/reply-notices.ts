/**
 * @file The notices of emailed replies that weren't added, or were added
 * without some of their files (decision 0072): queued by `takeMail` for the
 * person whose reply address a mail answered, at most
 * `RATE_LIMITS.replyNoticesPerUser` an hour, and read again when they're
 * sent, so nobody whose account is gone or deactivated gets one. The payload
 * holds IDs and a reason only; the names of the files left out wait on the
 * mail's `incoming_mail` row, and are cleared once the notice is sent.
 */
import { eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { incomingMail, request, user } from '@/db/schema';
import {
  type LeftOutFiles,
  refusalLinksToRequest,
  type ReplyNoticeNews,
} from '@/lib/incoming-mail';
import { formatRequestNumber, requestPath } from '@/lib/requests';

import type { ServiceContext } from '../context';
import getRequestPrefix from '../people/request-prefix';
import { queueJob, type ReplyNoticePayload, replyNoticeJob } from '../queue';
import { hitRateLimit, RATE_LIMITS } from '../rate-limit';

/**
 * Queues the notice of a refused reply, or of one added without some files,
 * unless its person has had too many this hour: anyone can send a mail with
 * their name on it to a reply address that leaked, and they shouldn't hear
 * of each one.
 *
 * @param db - The transaction that notes the mail as refused or added.
 * @param payload - Who to tell, about which request, and why or which mail.
 * @returns Whether it was queued.
 */
export async function queueReplyNotice(
  db: DatabaseOrTransaction,
  payload: ReplyNoticePayload,
): Promise<boolean> {
  const { allowed } = await hitRateLimit(
    { db },
    `reply-notice:user:${payload.recipientId}`,
    RATE_LIMITS.replyNoticesPerUser,
  );
  if (!allowed) {
    return false;
  }
  await queueJob(db, replyNoticeJob, payload);
  return true;
}

/** A notice of a reply by email, as it's sent. */
export interface ReplyNotice {
  /** The account's own address. */
  email: string;
  /** Their saved language, if any (`recipientLocale` decides). */
  locale: string | null;
  /** The request's number, with the saved prefix. */
  reference: string;
  /** The path of the request's page, or `null` when they may no longer open it. */
  path: string | null;
  /** What it tells. */
  news: ReplyNoticeNews;
}

/**
 * The names of the files left out of a mail's reply, while they wait for
 * its notice.
 *
 * @param db - Database client.
 * @param mailId - The mail's `incoming_mail` row.
 * @returns The files, or `null` once they're cleared (the notice was sent) or the row is gone.
 */
async function leftOutOf(db: DatabaseOrTransaction, mailId: string): Promise<LeftOutFiles | null> {
  const [found] = await db
    .select({ leftOut: incomingMail.leftOut })
    .from(incomingMail)
    .where(eq(incomingMail.id, mailId));
  return found?.leftOut ?? null;
}

/**
 * Forgets the names of the files left out of a mail's reply, once its
 * notice is sent: they're kept for it only.
 *
 * @param db - Database client.
 * @param payload - The notice's payload; nothing to forget for a refusal.
 */
export async function forgetLeftOutFiles(
  db: DatabaseOrTransaction,
  payload: ReplyNoticePayload,
): Promise<void> {
  if ('mailId' in payload) {
    await db.update(incomingMail).set({ leftOut: null }).where(eq(incomingMail.id, payload.mailId));
  }
}

/**
 * Reads what a notice of a reply by email shows, when it's sent.
 *
 * @param ctx - Service context.
 * @param payload - The job's payload.
 * @returns The notice, or `null` when the account is gone or deactivated, the request is gone, or
 *   the names of the files left out are (it was sent already).
 */
export async function readReplyNotice(
  ctx: Pick<ServiceContext, 'db'>,
  payload: ReplyNoticePayload,
): Promise<ReplyNotice | null> {
  const [[recipient], [found]] = await Promise.all([
    ctx.db
      .select({ email: user.email, locale: user.locale, deactivatedAt: user.deactivatedAt })
      .from(user)
      .where(eq(user.id, payload.recipientId)),
    ctx.db
      .select({ number: request.number })
      .from(request)
      .where(eq(request.id, payload.requestId)),
  ]);
  if (!recipient || recipient.deactivatedAt !== null || !found) {
    return null;
  }
  let news: ReplyNoticeNews;
  if ('mailId' in payload) {
    const leftOut = await leftOutOf(ctx.db, payload.mailId);
    if (!leftOut) {
      return null;
    }
    news = { kind: 'filesLeftOut', leftOut };
  } else {
    news = { kind: 'refused', reason: payload.reason };
  }
  const reference = formatRequestNumber(await getRequestPrefix(ctx.db), found.number);
  return {
    email: recipient.email,
    locale: recipient.locale,
    reference,
    // The reply was added, so its page is where the files can be added instead.
    path:
      news.kind === 'filesLeftOut' || refusalLinksToRequest(news.reason)
        ? requestPath(reference)
        : null,
    news,
  };
}
