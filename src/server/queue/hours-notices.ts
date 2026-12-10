/**
 * @file The queued emails about a company's reserved hours (`hours-notice`,
 * decision 0071): one job per person and piece of news, queued by the
 * `reserved-hours` job in the transaction that notes what it saw, so a
 * refusal for one never sends the others theirs twice. The payload holds
 * IDs, the kind and who it's for; the job reads names, addresses and the
 * balance when it sends the email.
 */
import { z } from 'zod';

import { HOURS_NOTICE_AUDIENCES, HOURS_NOTICE_KINDS } from '@/lib/hours';

import { defineQueuedKind } from './define';

/** An email about a company's reserved hours to one person. */
export const hoursNoticeJob = defineQueuedKind({
  name: 'hours-notice',
  payload: z.object({
    /** Who to tell. */
    recipientId: z.uuid(),
    /** The company whose reserved hours it's about. */
    companyId: z.uuid(),
    /** What it tells of. */
    kind: z.enum(HOURS_NOTICE_KINDS),
    /** Whether they're told as one of the company's Admins or as staff. */
    audience: z.enum(HOURS_NOTICE_AUDIENCES),
    /** The bundle, for news about one (`expiring`, `added`); `null` otherwise. */
    bundleId: z.uuid().nullable(),
  }),
});

/** What an `hours-notice` job holds. */
export type HoursNoticePayload = z.infer<typeof hoursNoticeJob.payload>;
