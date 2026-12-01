/**
 * @file Noting the SLA deadlines that passed (decision 0061): a line in the
 * request's conversation by nobody ("The response deadline was missed."),
 * which everyone on the request reads, and the news for the webhooks that
 * chose the `deadline` event. A deadline is noted once, whether its time ran
 * out or a change made it late (a late reply, a close after it passed, an SLA
 * whose times got shorter), and its line stays if a later change undoes the
 * miss. Noting it emails nobody and doesn't move the request's last activity.
 *
 * The `missed-deadlines` job runs this every five minutes. Each request is
 * locked as a change locks it and its deadlines worked out again first, so a
 * deadline a change has met meanwhile is never noted.
 */
import { and, asc, eq, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';

import { request, requestDeadline, requestEntry } from '@/db/schema';

import type { ServiceContext } from '../context';
import { CHANGE_MOMENT } from './change';
import syncDeadlines from './deadlines';
import { tellWebhooks } from './tell-webhooks';

/** How many requests one run looks at, at most (two deadlines each). */
const MAX_REQUESTS = 200;

/** A deadline that hasn't been noted yet and was passed (or past due) when it was last worked out. */
const UNNOTED_AND_PASSED = and(
  isNull(requestDeadline.missedNotedAt),
  ne(requestDeadline.state, 'ended'),
  or(
    lte(requestDeadline.passedAt, sql`now()`),
    and(eq(requestDeadline.state, 'running'), lte(requestDeadline.dueAt, sql`now()`)),
  ),
);

/**
 * Notes one request's deadlines that passed, with its row locked: works them
 * out again, then gives each passed one that isn't noted yet its line and its
 * webhook news.
 *
 * @param ctx - Service context.
 * @param requestId - The request.
 * @returns How many lines it added.
 */
async function noteRequest(ctx: ServiceContext, requestId: string): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ id: request.id, type: request.type })
      .from(request)
      .where(eq(request.id, requestId))
      .for('no key update');
    if (!locked) {
      return 0;
    }
    await syncDeadlines(tx, locked.id);
    const passed = await tx
      .select({ id: requestDeadline.id, kind: requestDeadline.kind })
      .from(requestDeadline)
      .where(
        and(
          eq(requestDeadline.requestId, locked.id),
          isNull(requestDeadline.missedNotedAt),
          ne(requestDeadline.state, 'ended'),
          isNotNull(requestDeadline.passedAt),
          lte(requestDeadline.passedAt, CHANGE_MOMENT),
        ),
      )
      .orderBy(asc(requestDeadline.kind));
    let added = 0;
    for (const deadline of passed) {
      // Once per deadline in the request's history: a deadline worked out anew (after a change of
      // type) that passes again has its line already.
      // eslint-disable-next-line no-await-in-loop -- At most two, in one transaction.
      const [entry] = await tx
        .insert(requestEntry)
        .values({
          requestId: locked.id,
          kind: 'deadline',
          authorSide: 'staff',
          toValue: deadline.kind,
          createdAt: CHANGE_MOMENT,
        })
        .onConflictDoNothing()
        .returning({ id: requestEntry.id });
      // eslint-disable-next-line no-await-in-loop -- As above.
      await tx
        .update(requestDeadline)
        .set({ missedNotedAt: CHANGE_MOMENT })
        .where(eq(requestDeadline.id, deadline.id));
      if (entry) {
        added += 1;
        // eslint-disable-next-line no-await-in-loop -- As above.
        await tellWebhooks(tx, { requestId: locked.id, typeKey: locked.type }, [
          { event: 'deadline', entryId: entry.id },
        ]);
      }
    }
    return added;
  });
}

/**
 * Notes the deadlines that passed since the last run, a request at a time,
 * until the run's deadline. Safe to run again, and alongside itself: each
 * request is locked, and a deadline once noted is left alone.
 *
 * @param ctx - Service context.
 * @param stopAt - When to stop starting new work.
 * @returns How many lines it added.
 */
export default async function noteMissedDeadlines(
  ctx: ServiceContext,
  stopAt: Date,
): Promise<{ noted: number }> {
  const rows = await ctx.db
    .selectDistinct({ requestId: requestDeadline.requestId })
    .from(requestDeadline)
    .where(UNNOTED_AND_PASSED)
    .orderBy(asc(requestDeadline.requestId))
    .limit(MAX_REQUESTS);
  let noted = 0;
  for (const { requestId } of rows) {
    if (Date.now() >= stopAt.getTime()) {
      break;
    }
    // eslint-disable-next-line no-await-in-loop -- One request at a time, each in its own transaction.
    noted += await noteRequest(ctx, requestId);
  }
  return { noted };
}
