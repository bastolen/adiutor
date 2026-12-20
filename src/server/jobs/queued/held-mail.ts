/**
 * @file Sends a queued email asking someone whether to raise the mail they
 * sent to the support address as a request, or to add it to the request its
 * subject named as a reply (`heldMailJob`, decision 0075), in their language
 * and zone, to their account's own address. The link is made only now, once
 * it's sure to be sent (`heldMailEmailFor`), so it's skipped, without a
 * token, when incoming mail is off, the mail was confirmed or expired, or the
 * person can no longer raise by email (or reply to the request a held reply
 * names). A mail problem throws, so the job is tried again later, and the
 * link of the email sent last is the one that works.
 */
import { heldMailEmail } from '@/emails/held-mail';
import { heldMailPath } from '@/lib/incoming-mail';

import { loadEmailBrand } from '../../branding';
import { activeReplyAddress, heldMailEmailFor } from '../../incoming-mail';
import { heldMailJob } from '../../queue';
import recipientLocale from '../../recipient-locale';
import recipientTimeFormat from '../../recipient-time-format';
import recipientTimeZone from '../../recipient-time-zone';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(
  heldMailJob,
  /**
   * Sends one email.
   *
   * @param ctx - Service context.
   * @param job - The job.
   * @returns `done`, or `skipped` when there's nothing to ask any more.
   */
  async (ctx, job) => {
    const supportAddress = await activeReplyAddress(ctx.db);
    if (!supportAddress) {
      return 'skipped';
    }
    const held = await heldMailEmailFor(ctx, job.payload.heldMailId);
    if (!held) {
      return 'skipped';
    }
    const email = await heldMailEmail(held.to, {
      appUrl: ctx.baseUrl,
      brand: await loadEmailBrand(ctx.db),
      locale: await recipientLocale(ctx, held.locale),
      timeZone: await recipientTimeZone(ctx, held.timeZone),
      timeFormat: await recipientTimeFormat(ctx, held.timeFormat),
      supportAddress,
      receivedAt: held.receivedAt,
      url: `${ctx.baseUrl}${heldMailPath(held.token)}`,
      reference: held.reference,
    });
    // It answers a mail, so an out-of-office reply mustn't answer it in turn.
    await ctx.sendEmail({ ...email, autoReplied: true });
    return 'done';
  },
);
