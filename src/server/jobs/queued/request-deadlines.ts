/**
 * @file Works open requests' SLA deadlines out again (decision 0061), a
 * chunk of requests per run, each in a transaction of its own with its row
 * locked as a change locks it, then queues itself for the next chunk. Safe
 * to run again: working a deadline out twice stores the same thing.
 */
import { and, asc, eq, gt, inArray, isNotNull, notInArray, type SQL } from 'drizzle-orm';

import { companySla, request } from '@/db/schema';
import { CLOSED_REQUEST_STATUSES } from '@/lib/requests';

import type { ServiceContext } from '../../context';
import { queueJob, requestDeadlinesJob } from '../../queue';
import { syncDeadlines } from '../../requests';
import { handleQueuedJob } from '../define';

/** How many requests one run works out. */
const CHUNK = 50;

/**
 * Works out the deadlines of one chunk of open requests in scope.
 *
 * @param ctx - Service context.
 * @param payload - The scope and where to go on.
 * @param payload.companyId - One company's requests, or `null`.
 * @param payload.slaId - The requests of the companies with this SLA, or `null`.
 * @param payload.after - The request to go on after, or `null`.
 * @returns How many requests it worked out, and the last one when there may be more.
 */
export async function workOutOpenDeadlines(
  ctx: ServiceContext,
  payload: { companyId: string | null; slaId: string | null; after: string | null },
): Promise<{ count: number; next: string | null }> {
  const scope: SQL[] = [
    isNotNull(request.companyId),
    notInArray(request.status, [...CLOSED_REQUEST_STATUSES]),
  ];
  if (payload.companyId) {
    scope.push(eq(request.companyId, payload.companyId));
  }
  if (payload.slaId) {
    scope.push(
      inArray(
        request.companyId,
        ctx.db
          .select({ companyId: companySla.companyId })
          .from(companySla)
          .where(eq(companySla.slaId, payload.slaId)),
      ),
    );
  }
  if (payload.after) {
    scope.push(gt(request.id, payload.after));
  }
  const rows = await ctx.db
    .select({ id: request.id })
    .from(request)
    .where(and(...scope))
    .orderBy(asc(request.id))
    .limit(CHUNK);
  for (const { id } of rows) {
    // eslint-disable-next-line no-await-in-loop -- One request at a time, each locked in its own transaction.
    await ctx.db.transaction(async (tx) => {
      await tx
        .select({ id: request.id })
        .from(request)
        .where(eq(request.id, id))
        .for('no key update');
      await syncDeadlines(tx, id);
    });
  }
  return { count: rows.length, next: rows.length === CHUNK ? (rows.at(-1)?.id ?? null) : null };
}

export default handleQueuedJob(
  requestDeadlinesJob,
  /**
   * Works out one chunk, and queues the next when there may be more.
   *
   * @param ctx - Service context.
   * @param job - The job.
   * @returns `done`, or `skipped` when there was nothing to work out.
   */
  async (ctx, job) => {
    const { count, next } = await workOutOpenDeadlines(ctx, job.payload);
    if (next) {
      await queueJob(ctx.db, requestDeadlinesJob, { ...job.payload, after: next });
    }
    return count > 0 ? 'done' : 'skipped';
  },
);
