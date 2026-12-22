/**
 * @file Makes a copy of a company's data a step at a time (decision 0102),
 * for the `company-copy` job: each step reads a little, then stores it, moves
 * the copy on and queues the next step in one transaction. So a step that
 * runs twice stores nothing twice, and one that was stopped is done again
 * from where the last one ended.
 */
import { and, eq, inArray, isNull, lt, notExists, or, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { company, companyCopy, companyCopyEntry, queuedJob } from '@/db/schema';
import { COMPANY_COPY_DAYS, COMPANY_COPY_STUCK_HOURS } from '@/lib/company-copy';
import { env } from '@/lib/env';

import type { ServiceContext } from '../context';
import getRequestPrefix from '../people/request-prefix';
import getStaffName from '../people/staff-name';
import { companyCopyFinishedJob, companyCopyJob, queueJob } from '../queue';
import collect from './collect';
import placeInParts, { PART_BYTES, VERCEL_PART_BYTES } from './parts';
import copyReader from './reader';

/** How many entries one statement stores. */
const ENTRIES_PER_INSERT = 200;

/** Until when a copy that's finished now is kept. */
const ENDS_AT = sql`now() + make_interval(days => ${COMPANY_COPY_DAYS})`;

/**
 * Makes one step of a copy, and queues the next one, or the email that it's
 * ready.
 *
 * @param ctx - Service context.
 * @param copyId - The copy.
 * @param partBytes - The most bytes in a part of its ZIP.
 * @returns Whether it did a step: not when the copy is gone or finished, or another run did this
 *   step first.
 */
export default async function makeCompanyCopy(
  ctx: ServiceContext,
  copyId: string,
  partBytes: number = env.VERCEL === '1' ? VERCEL_PART_BYTES : PART_BYTES,
): Promise<boolean> {
  const [found] = await ctx.db
    .select({
      copy: companyCopy,
      company: { id: company.id, name: company.name, slug: company.slug },
    })
    .from(companyCopy)
    .innerJoin(company, eq(company.id, companyCopy.companyId))
    .where(and(eq(companyCopy.id, copyId), eq(companyCopy.state, 'making')));
  if (!found) {
    return false;
  }
  const { stage, cursor, projectKey, kind } = found.copy;
  const collected = await collect(ctx, stage, {
    kind,
    reader: copyReader(found.company.id, kind),
    company: found.company,
    askedAt: found.copy.createdAt,
    after: cursor,
    projectKey,
    locale: found.copy.locale,
    staffName: await getStaffName(ctx.db),
    context: {
      baseUrl: ctx.baseUrl.replace(/\/$/, ''),
      prefix: await getRequestPrefix(ctx.db),
    },
  });

  return ctx.db.transaction(async (tx) => {
    // The copy's row first: it's gone when something was deleted for good since this step read
    // it (`forgetCompanyCopies`), and then nothing of what was read is stored.
    const [locked] = await tx
      .select()
      .from(companyCopy)
      .where(
        and(
          eq(companyCopy.id, copyId),
          eq(companyCopy.state, 'making'),
          eq(companyCopy.stage, stage),
          eq(companyCopy.cursor, cursor),
          projectKey === null
            ? isNull(companyCopy.projectKey)
            : eq(companyCopy.projectKey, projectKey),
        ),
      )
      .for('update');
    if (!locked) {
      return false;
    }
    const { placed, so } = placeInParts(collected.entries, locked, partBytes);
    const rows = placed.map(({ entry, part }) => ({
      copyId,
      part,
      path: entry.path,
      content: 'content' in entry ? entry.content : null,
      attachmentId: 'content' in entry ? null : entry.attachmentId,
    }));
    for (let start = 0; start < rows.length; start += ENTRIES_PER_INSERT) {
      // eslint-disable-next-line no-await-in-loop -- One statement at a time in a transaction.
      await tx.insert(companyCopyEntry).values(rows.slice(start, start + ENTRIES_PER_INSERT));
    }
    await tx
      .update(companyCopy)
      .set({
        ...so,
        requests: locked.requests + collected.requests,
        tasks: locked.tasks + (collected.tasks ?? 0),
        ...(collected.next
          ? {
              stage: collected.next.stage,
              cursor: collected.next.after,
              projectKey: collected.next.projectKey ?? null,
            }
          : { state: 'ready' as const, finishedAt: sql`now()`, endsAt: ENDS_AT }),
      })
      .where(eq(companyCopy.id, copyId));
    if (collected.next) {
      await queueJob(tx, companyCopyJob, { copyId });
    } else {
      await queueJob(tx, companyCopyFinishedJob, { copyId });
    }
    return true;
  });
}

/**
 * Marks copies as failed, drops what they held so far, and queues the email
 * that says so to whoever asked.
 *
 * @param tx - The transaction.
 * @param copyIds - The copies, locked.
 */
async function giveUp(tx: DatabaseTransaction, copyIds: readonly string[]): Promise<void> {
  for (const copyId of copyIds) {
    // eslint-disable-next-line no-await-in-loop -- One statement at a time in a transaction.
    await tx.delete(companyCopyEntry).where(eq(companyCopyEntry.copyId, copyId));
    // eslint-disable-next-line no-await-in-loop -- See above.
    await tx
      .update(companyCopy)
      .set({ state: 'failed', finishedAt: sql`now()`, endsAt: ENDS_AT })
      .where(eq(companyCopy.id, copyId));
    // eslint-disable-next-line no-await-in-loop -- See above.
    await queueJob(tx, companyCopyFinishedJob, { copyId });
  }
}

/**
 * Gives a copy up once its step failed for the last time.
 *
 * @param ctx - Service context.
 * @param copyId - The copy.
 */
export async function giveUpCompanyCopy(ctx: ServiceContext, copyId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: companyCopy.id })
      .from(companyCopy)
      .where(and(eq(companyCopy.id, copyId), eq(companyCopy.state, 'making')))
      .for('update');
    await giveUp(
      tx,
      locked.map(({ id }) => id),
    );
  });
}

/**
 * Tidies up the copies, for the hourly `company-copies` job: deletes those
 * that are over, and gives up those nothing is making any more, so the
 * company can have another. A copy that's being made always has its next
 * step queued or running; one whose last attempt was stopped halfway (the
 * platform's time limit, a restart) or whose job was discarded has none. One
 * that's still going after `COMPANY_COPY_STUCK_HOURS` is given up too.
 *
 * @param ctx - Service context.
 * @returns How many it deleted, and how many it gave up.
 */
export async function tidyCompanyCopies(
  ctx: ServiceContext,
): Promise<{ companyCopies: number; stuckCopies: number }> {
  const deleted = await ctx.db
    .delete(companyCopy)
    .where(lt(companyCopy.endsAt, sql`now()`))
    .returning({ id: companyCopy.id });
  const stuckCopies = await ctx.db.transaction(async (tx) => {
    const nextStep = tx
      .select({ id: queuedJob.id })
      .from(queuedJob)
      .where(
        and(
          eq(queuedJob.kind, companyCopyJob.name),
          inArray(queuedJob.status, ['queued', 'running']),
          sql`${queuedJob.payload}->>'copyId' = ${companyCopy.id}::text`,
        ),
      );
    const stuck = await tx
      .select({ id: companyCopy.id })
      .from(companyCopy)
      .where(
        and(
          eq(companyCopy.state, 'making'),
          or(
            notExists(nextStep),
            lt(
              companyCopy.createdAt,
              sql`now() - make_interval(hours => ${COMPANY_COPY_STUCK_HOURS})`,
            ),
          ),
        ),
      )
      .for('update');
    await giveUp(
      tx,
      stuck.map(({ id }) => id),
    );
    return stuck.length;
  });
  return { companyCopies: deleted.length, stuckCopies };
}
