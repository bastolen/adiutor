/**
 * @file The notices of emailed replies that weren't added (decision 0072):
 * queued by `takeMail` for the person whose reply address a mail answered,
 * at most `RATE_LIMITS.replyNoticesPerUser` an hour, and read again when
 * they're sent, so nobody whose account is gone or deactivated gets one.
 * The payload holds IDs and a reason only.
 */
import { eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { request, user } from '@/db/schema';
import { refusalLinksToRequest } from '@/lib/incoming-mail';
import { formatRequestNumber, requestPath } from '@/lib/requests';

import type { ServiceContext } from '../context';
import getRequestPrefix from '../people/request-prefix';
import { queueJob, type ReplyNoticePayload, replyNoticeJob } from '../queue';
import { hitRateLimit, RATE_LIMITS } from '../rate-limit';

/**
 * Queues the notice of a refused reply, unless its person has had too many
 * this hour: anyone can send a mail with their name on it to a reply address
 * that leaked, and they shouldn't hear of each one.
 *
 * @param db - The transaction that notes the mail as refused.
 * @param payload - Who to tell, about which request, and why.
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

/** A notice of a refused reply, as it's sent. */
export interface ReplyNotice {
  /** The account's own address. */
  email: string;
  /** Their saved language, if any (`recipientLocale` decides). */
  locale: string | null;
  /** The request's number, with the saved prefix. */
  reference: string;
  /** The path of the request's page, or `null` when they may no longer open it. */
  path: string | null;
}

/**
 * Reads what a notice of a refused reply shows, when it's sent.
 *
 * @param ctx - Service context.
 * @param payload - The job's payload.
 * @returns The notice, or `null` when the account is gone or deactivated, or the request is gone.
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
  return {
    email: recipient.email,
    locale: recipient.locale,
    reference: formatRequestNumber(await getRequestPrefix(ctx.db), found.number),
    path: refusalLinksToRequest(payload.reason) ? requestPath(found.number) : null,
  };
}
