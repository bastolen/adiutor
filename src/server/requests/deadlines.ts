/**
 * @file Working out a request's SLA deadlines and storing them
 * (`request_deadline`, decision 0061), in the transaction of every change
 * that can move them: raising it, a status change, the staff's first reply,
 * a new type; and when its company's SLA or the calendar changes. The rules
 * are in `src/lib/slas/` (`workOutDeadline`); this reads the request's
 * history for them. A decided deadline stays as it was; an undecided one
 * goes when the request no longer has an SLA time for it, unless it has
 * passed already: then it's decided as missed, so no change hides a miss.
 */
import { and, asc, eq, inArray, min, notInArray, type SQL, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import {
  companyInactivePeriod,
  companySla,
  request,
  requestDeadline,
  requestEntry,
  slaTarget,
} from '@/db/schema';
import { defined } from '@/lib/defined';
import { isRequestStatus, type RequestStatus } from '@/lib/requests';
import {
  countedBetween,
  DEADLINE_KINDS,
  type DeadlineFacts,
  type DeadlineKind,
  type DeadlineState,
  workOutDeadline,
} from '@/lib/slas';

import { loadWorkCalendar } from '../slas';

/**
 * The entries that answer a request for the staff, as a condition on
 * `request_entry`: a reply the staff side wrote. The first of them meets a
 * request's response deadline, and starts its first response on the
 * Requests report (`src/server/reports/times.ts`), so both count the same
 * reply.
 */
export const STAFF_REPLY: SQL = defined(
  and(eq(requestEntry.kind, 'comment'), eq(requestEntry.authorSide, 'staff')),
  'the condition of a staff reply',
);

/** The states of a deadline that's still being counted, which a change works out again. */
const UNDECIDED: readonly DeadlineState[] = ['running', 'paused'];

/**
 * Retires a request's undecided deadlines of some kinds: it no longer has an
 * SLA time for them (its type has none, or its company no SLA). One that
 * hasn't passed goes; one that has passed is decided as missed at that
 * moment, with the counted time it was over, so a change never hides a miss
 * from the reports (the `missed-deadlines` job then notes it, if it hadn't).
 *
 * @param tx - The change's transaction.
 * @param requestId - The request.
 * @param kinds - Which deadlines.
 * @param now - Now, in milliseconds.
 */
async function retireUndecided(
  tx: DatabaseTransaction,
  requestId: string,
  kinds: readonly DeadlineKind[],
  now: number,
): Promise<void> {
  if (kinds.length === 0) {
    return;
  }
  const ofKinds = and(
    eq(requestDeadline.requestId, requestId),
    inArray(requestDeadline.kind, [...kinds]),
    inArray(requestDeadline.state, [...UNDECIDED]),
  );
  const rows = await tx
    .select({
      id: requestDeadline.id,
      state: requestDeadline.state,
      counting: requestDeadline.counting,
      dueAt: requestDeadline.dueAt,
      passedAt: requestDeadline.passedAt,
      remainingSeconds: requestDeadline.remainingSeconds,
    })
    .from(requestDeadline)
    .where(ofKinds);
  // Passed: worked out as passed, or running past its due moment since it was last worked out.
  const passed = rows.flatMap((row) => {
    const at = row.passedAt ?? (row.state === 'running' && row.dueAt !== null ? row.dueAt : null);
    return at !== null && at.getTime() <= now ? [{ ...row, at }] : [];
  });
  // A running deadline counted on since it passed, with no pause since (a pause works it out).
  const calendar = passed.some(({ state }) => state === 'running')
    ? await loadWorkCalendar(tx)
    : null;
  for (const row of passed) {
    const over =
      row.state === 'running' && calendar
        ? -Math.round(countedBetween(calendar, row.counting, row.at.getTime(), now) / 1000)
        : row.remainingSeconds;
    // eslint-disable-next-line no-await-in-loop -- At most two rows, in one transaction.
    await tx
      .update(requestDeadline)
      .set({
        state: 'missed',
        decidedAt: new Date(now),
        passedAt: row.at,
        dueAt: null,
        soonAt: null,
        remainingSeconds: over,
        computedAt: new Date(now),
      })
      .where(eq(requestDeadline.id, row.id));
  }
  await tx.delete(requestDeadline).where(
    and(
      ofKinds,
      passed.length > 0
        ? notInArray(
            requestDeadline.id,
            passed.map(({ id }) => id),
          )
        : undefined,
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
    await retireUndecided(tx, requestId, DEADLINE_KINDS, now);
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
    await retireUndecided(tx, requestId, DEADLINE_KINDS, now);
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
    .where(and(eq(requestEntry.requestId, requestId), STAFF_REPLY));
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
  await retireUndecided(tx, requestId, gone, now);
}
