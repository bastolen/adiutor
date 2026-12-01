/**
 * @file The queued job that works open requests' SLA deadlines out again
 * (decision 0061) after a change that moves them for many requests at once:
 * an SLA's times, a company's SLA, its deactivation or reactivation, the
 * business hours, the closed days or the default time zone. Queued in the
 * change's transaction; the job (`src/server/jobs/queued/request-deadlines.ts`)
 * goes through the requests a chunk at a time.
 */
import { and, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseOrTransaction } from '@/db';
import { queuedJob } from '@/db/schema';

import { defineQueuedKind } from './define';
import { queueJob } from './queue-job';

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

/**
 * Queues working out the open requests' deadlines again for a scope, unless
 * a run for it (or for every company) is queued already and hasn't started:
 * that run reads the change when it starts, so several changes in a row make
 * one sweep, not one each. Call it in the change's transaction.
 *
 * @param db - The change's transaction.
 * @param scope - Whose requests: one company's, the companies with one SLA, or (both `null`) every
 *   company's.
 * @param scope.companyId - One company, or `null`.
 * @param scope.slaId - One SLA, or `null`.
 * @returns Whether it queued one.
 */
export async function queueDeadlineSweep(
  db: DatabaseOrTransaction,
  scope: { companyId: string | null; slaId: string | null },
): Promise<boolean> {
  const everyCompany = { companyId: null, slaId: null, after: null };
  const [waiting] = await db
    .select({ id: queuedJob.id })
    .from(queuedJob)
    .where(
      and(
        eq(queuedJob.kind, requestDeadlinesJob.name),
        eq(queuedJob.status, 'queued'),
        or(
          sql`${queuedJob.payload} @> ${JSON.stringify(everyCompany)}::jsonb`,
          sql`${queuedJob.payload} @> ${JSON.stringify({ ...scope, after: null })}::jsonb`,
        ),
      ),
    )
    .limit(1);
  if (waiting) {
    return false;
  }
  await queueJob(db, requestDeadlinesJob, { ...scope, after: null });
  return true;
}
