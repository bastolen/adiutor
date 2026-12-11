/**
 * @file Sends a queued email telling someone their emailed reply wasn't
 * added to its request, and why (`replyNoticeJob`, decision 0072), in their
 * language, to their account's own address. What it shows is read when it's
 * sent (`readReplyNotice`), so it's skipped once the account or the request
 * is gone. A mail problem throws, so the job is tried again later.
 */
import { replyNoticeEmail } from '@/emails/reply-notice';

import { loadEmailBrand } from '../../branding';
import { readReplyNotice } from '../../incoming-mail';
import { replyNoticeJob } from '../../queue';
import recipientLocale from '../../recipient-locale';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(
  replyNoticeJob,
  /**
   * Sends one email.
   *
   * @param ctx - Service context.
   * @param job - The job.
   * @returns `done`, or `skipped` when the recipient or the request is gone.
   */
  async (ctx, job) => {
    const notice = await readReplyNotice(ctx, job.payload);
    if (!notice) {
      return 'skipped';
    }
    const email = await replyNoticeEmail(notice.email, {
      appUrl: ctx.baseUrl,
      brand: await loadEmailBrand(ctx.db),
      locale: await recipientLocale(ctx, notice.locale),
      reference: notice.reference,
      reason: job.payload.reason,
      url: notice.path === null ? null : `${ctx.baseUrl}${notice.path}`,
    });
    // It answers a mail, so an out-of-office reply mustn't answer it in turn.
    await ctx.sendEmail({ ...email, autoReplied: true });
    return 'done';
  },
);
