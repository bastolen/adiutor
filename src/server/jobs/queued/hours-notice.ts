/**
 * @file Sends a queued email about a company's reserved hours
 * (`hoursNoticeJob`, decision 0071) to one person, in their language: the
 * hours are running low or used up, a bundle is about to expire, or hours
 * were added. What it shows is read when it's sent (`readHoursNotice`), so
 * it's skipped when it's no longer true or no longer theirs to get. A mail
 * problem throws, so the job is tried again later.
 */
import { hoursNoticeEmail } from '@/emails/hours-notice';

import { loadEmailBrand } from '../../branding';
import { readHoursNotice } from '../../hours';
import { hoursNoticeJob } from '../../queue';
import recipientLocale from '../../recipient-locale';
import { handleQueuedJob } from '../define';

export default handleQueuedJob(
  hoursNoticeJob,
  /**
   * Sends one email.
   *
   * @param ctx - Service context.
   * @param job - The job.
   * @returns `done`, or `skipped` when the news or the recipient is no longer one to tell.
   */
  async (ctx, job) => {
    const notice = await readHoursNotice(ctx, job.payload);
    if (!notice) {
      return 'skipped';
    }
    await ctx.sendEmail(
      await hoursNoticeEmail(notice.email, {
        appUrl: ctx.baseUrl,
        brand: await loadEmailBrand(ctx.db),
        locale: await recipientLocale(ctx, notice.locale),
        kind: job.payload.kind,
        audience: job.payload.audience,
        company: notice.company,
        left: notice.left,
        lowMinutes: notice.lowMinutes,
        bundle: notice.bundle,
        url: `${ctx.baseUrl}/companies/${encodeURIComponent(notice.slug)}/hours`,
      }),
    );
    return 'done';
  },
);
