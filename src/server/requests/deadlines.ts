/**
 * @file Working out a request's SLA deadlines and storing them
 * (`request_deadline`, decision 0061), in the transaction of every change
 * that can move them: raising it, a status change, the staff's first reply,
 * a new type; and when its company's SLA or the calendar changes. The rules
 * are in `src/lib/slas/` (`workOutDeadline`); this reads the request's
 * history for them. A decided deadline stays as it was; an undecided one
 * goes when the request no longer has an SLA time for it.
 */
import { and, asc, eq, inArray, min, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import {
  companyInactivePeriod,
  companySla,
  request,
  requestDeadline,
  requestEntry,
  slaTarget,
} from '@/db/schema';
import { isRequestStatus, type RequestStatus } from '@/lib/requests';
import {
  DEADLINE_KINDS,
  type DeadlineFacts,
  type DeadlineKind,
  type DeadlineState,
  workOutDeadline,
} from '@/lib/slas';

import { loadWorkCalendar } from '../slas';

/** The states of a deadline that's still being counted, which a change works out again. */
const UNDECIDED: readonly DeadlineState[] = ['running', 'paused'];

/**
 * Removes a request's undecided deadlines of some kinds: it no longer has an
 * SLA time for them.
 *
 * @param tx - The change's transaction.
 * @param requestId - The request.
 * @param kinds - Which deadlines.
 */
async function dropUndecided(
  tx: DatabaseTransaction,
  requestId: string,
  kinds: readonly DeadlineKind[],
): Promise<void> {
  if (kinds.length === 0) {
    return;
  }
  await tx
    .delete(requestDeadline)
    .where(
      and(
        eq(requestDeadline.requestId, requestId),
        inArray(requestDeadline.kind, [...kinds]),
        inArray(requestDeadline.state, [...UNDECIDED]),
      ),
    );
}

/**
 * Works out a request's deadlines again and stores them. Called with the
 * request's row locked (`changeRequest`), or by a job that locks it.
 *
 * Now is the database's clock, as the change's entries are timed
 * (`CHANGE_MOMENT`): a pause the same change started is never later than now,
 * however the server's clock differs.
 *
 * @param tx - The change's transaction.
 * @param requestId - The request.
 * @param givenNow - Now, in milliseconds, instead of the database's clock (for tests).
 */
export default async function syncDeadlines(
  tx: DatabaseTransaction,
  requestId: string,
  givenNow?: number,
): Promise<void> {
  const [found] = await tx
    .select({
      companyId: request.companyId,
      type: request.type,
      createdAt: request.createdAt,
      side: request.createdBySide,
      clock: sql`clock_timestamp()`.mapWith(request.createdAt),
    })
    .from(request)
    .where(eq(request.id, requestId));
  if (!found) {
    return;
  }
  const now = givenNow ?? found.clock.getTime();
  if (found.companyId === null) {
    await dropUndecided(tx, requestId, DEADLINE_KINDS);
    return;
  }
  const [given] = await tx
    .select({
      slaId: companySla.slaId,
      givenAt: companySla.createdAt,
      counting: slaTarget.counting,
      responseMinutes: slaTarget.responseMinutes,
      resolutionMinutes: slaTarget.resolutionMinutes,
    })
    .from(companySla)
    .leftJoin(
      slaTarget,
      and(eq(slaTarget.slaId, companySla.slaId), eq(slaTarget.requestTypeKey, found.type)),
    )
    .where(eq(companySla.companyId, found.companyId));
  if (!given?.counting) {
    await dropUndecided(tx, requestId, DEADLINE_KINDS);
    return;
  }
  const { counting } = given;
  const existing = await tx
    .select({
      kind: requestDeadline.kind,
      state: requestDeadline.state,
      appliesFrom: requestDeadline.appliesFrom,
    })
    .from(requestDeadline)
    .where(eq(requestDeadline.requestId, requestId));
  const statusRows = await tx
    .select({ at: requestEntry.createdAt, to: requestEntry.toValue })
    .from(requestEntry)
    .where(and(eq(requestEntry.requestId, requestId), eq(requestEntry.kind, 'status')))
    .orderBy(asc(requestEntry.id));
  const [reply] = await tx
    .select({ at: min(requestEntry.createdAt) })
    .from(requestEntry)
    .where(
      and(
        eq(requestEntry.requestId, requestId),
        eq(requestEntry.kind, 'comment'),
        eq(requestEntry.authorSide, 'staff'),
      ),
    );
  const periods = await tx
    .select({ startedAt: companyInactivePeriod.startedAt, endedAt: companyInactivePeriod.endedAt })
    .from(companyInactivePeriod)
    .where(eq(companyInactivePeriod.companyId, found.companyId));
  const calendar = await loadWorkCalendar(tx);

  const facts: Omit<DeadlineFacts, 'appliesFrom'> = {
    raisedAt: found.createdAt.getTime(),
    raisedBySide: found.side,
    statusChanges: statusRows.flatMap(({ at, to }) =>
      isRequestStatus(to) ? [{ at: at.getTime(), to: to satisfies RequestStatus }] : [],
    ),
    firstStaffReplyAt: reply?.at ? reply.at.getTime() : null,
    inactivePeriods: periods.map(({ startedAt, endedAt }) => ({
      startedAt: startedAt.getTime(),
      endedAt: endedAt ? endedAt.getTime() : null,
    })),
    now,
  };
  const byKind = new Map(existing.map((row) => [row.kind, row]));
  /**
   * A moment as the table stores it.
   *
   * @param moment - Milliseconds, or `null`.
   * @returns The date, or `null`.
   */
  const at = (moment: number | null | undefined) =>
    moment === null || moment === undefined ? null : new Date(moment);
  const gone: DeadlineKind[] = [];
  const kept = DEADLINE_KINDS.flatMap((kind) => {
    const current = byKind.get(kind);
    // A decided deadline stays as it was decided.
    if (current && !UNDECIDED.includes(current.state)) {
      return [];
    }
    const minutes = kind === 'response' ? given.responseMinutes : given.resolutionMinutes;
    // Since the request had the deadline, or from when it was raised (or its company was given
    // its SLA, if that was later): a decision before that ends it.
    const appliesFrom =
      current?.appliesFrom ??
      new Date(Math.max(found.createdAt.getTime(), given.givenAt.getTime()));
    const worked =
      minutes === null
        ? null
        : workOutDeadline(
            kind,
            { ...facts, appliesFrom: appliesFrom.getTime() },
            { counting, minutes },
            calendar,
          );
    if (minutes === null || worked === null) {
      gone.push(kind);
      return [];
    }
    const values = {
      state: worked.state,
      slaId: given.slaId,
      typeKey: found.type,
      counting,
      targetMinutes: minutes,
      dueAt: at(worked.state === 'running' ? worked.dueAt : null),
      soonAt: at(worked.state === 'running' ? worked.soonAt : null),
      remainingSeconds: 'remainingMs' in worked ? Math.round(worked.remainingMs / 1000) : null,
      passedAt: at('passedAt' in worked ? worked.passedAt : null),
      decidedAt: at('decidedAt' in worked ? worked.decidedAt : null),
      computedAt: new Date(now),
    };
    return [{ kind, appliesFrom, values }];
  });
  for (const { kind, appliesFrom, values } of kept) {
    // eslint-disable-next-line no-await-in-loop -- At most two rows, one after the other in one transaction.
    await tx
      .insert(requestDeadline)
      .values({ requestId, kind, companyId: found.companyId, appliesFrom, ...values })
      .onConflictDoUpdate({
        target: [requestDeadline.requestId, requestDeadline.kind],
        set: values,
      });
  }
  await dropUndecided(tx, requestId, gone);
}
