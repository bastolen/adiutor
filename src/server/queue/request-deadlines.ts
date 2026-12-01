/**
 * @file The queued job that works open requests' SLA deadlines out again
 * (decision 0061) after a change that moves them for many requests at once:
 * an SLA's times, a company's SLA, its deactivation or reactivation, the
 * business hours, the closed days or the default time zone. Queued in the
 * change's transaction; the job (`src/server/jobs/queued/request-deadlines.ts`)
 * goes through the requests a chunk at a time.
 */
import { z } from 'zod';

import { defineQueuedKind } from './define';

/** Working open requests' deadlines out again: queue it in the change's transaction. */
export const requestDeadlinesJob = defineQueuedKind({
  name: 'request-deadlines',
  payload: z.object({
    /** One company's open requests, or `null`. */
    companyId: z.uuid().nullable(),
    /** The open requests of the companies that have this SLA, or `null`. */
    slaId: z.uuid().nullable(),
    /** The request to go on after, in ID order, or `null` to start; neither scope is every company's. */
    after: z.uuid().nullable(),
  }),
});
