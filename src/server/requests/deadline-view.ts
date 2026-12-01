/**
 * @file A request's SLA deadlines as its readers see them (decision 0061):
 * the SLA they were worked out with, and how each stands now. Every reader
 * of a request sees them, the company's people too, on its page and as
 * labels in the lists and on the board. The stored state is read here and
 * turned into how it stands at the moment it's read (`deadlineStatus`), so a
 * page is never out of date with the clock.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';

import type { Database } from '@/db';
import { companySla, requestDeadline, sla } from '@/db/schema';
import {
  DEADLINE_KINDS,
  type DeadlineKind,
  deadlineStatus,
  type DeadlineStatus,
  type SlaCounting,
} from '@/lib/slas';

/** One of a request's deadlines, as its readers see it. */
export interface RequestDeadlineView {
  /** Which deadline. */
  kind: DeadlineKind;
  /** How it stands now. */
  status: DeadlineStatus;
  /** When it's due, while it runs; `null` otherwise, or when the calendar never counts that much. */
  dueAt: Date | null;
  /**
   * The counted time left, in seconds: while it stands still, and when it was
   * met; below zero for the time over, once it passed. `null` while it runs or
   * once it ended without an outcome.
   */
  remainingSeconds: number | null;
  /** How much counted time it has, in minutes. */
  targetMinutes: number;
  /** How its time is counted. */
  counting: SlaCounting;
  /** When it was decided (the first staff reply, or the first close), or `null`. */
  decidedAt: Date | null;
}

/** A request's deadlines, as its readers see them. */
export interface RequestDeadlines {
  /**
   * The name of its company's SLA, when its deadlines were worked out with
   * it; `null` otherwise. Deadlines decided under an SLA the company no
   * longer has stay, without its name: the company isn't given the names of
   * other SLAs.
   */
  slaName: string | null;
  /** Its deadlines, the response first; empty when it has none. */
  deadlines: RequestDeadlineView[];
}

/** A request without deadlines. */
const NONE: RequestDeadlines = { slaName: null, deadlines: [] };

/**
 * Loads the deadlines of some requests and how each stands now. Who may read
 * the requests is checked by the caller: their deadlines are for every reader.
 *
 * @param db - The database.
 * @param requestIds - The requests.
 * @param now - Now, in milliseconds (for tests).
 * @returns Each request's deadlines, by its ID; a request without any isn't in it.
 */
export async function loadRequestDeadlines(
  db: Database,
  requestIds: readonly string[],
  now: number = Date.now(),
): Promise<Map<string, RequestDeadlines>> {
  if (requestIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      requestId: requestDeadline.requestId,
      kind: requestDeadline.kind,
      state: requestDeadline.state,
      dueAt: requestDeadline.dueAt,
      soonAt: requestDeadline.soonAt,
      remainingSeconds: requestDeadline.remainingSeconds,
      targetMinutes: requestDeadline.targetMinutes,
      counting: requestDeadline.counting,
      decidedAt: requestDeadline.decidedAt,
      slaName: sla.name,
      // Whether it's the company's SLA now.
      current: companySla.id,
    })
    .from(requestDeadline)
    .innerJoin(sla, eq(sla.id, requestDeadline.slaId))
    .leftJoin(
      companySla,
      and(
        eq(companySla.companyId, requestDeadline.companyId),
        eq(companySla.slaId, requestDeadline.slaId),
      ),
    )
    .where(inArray(requestDeadline.requestId, [...requestIds]))
    .orderBy(asc(requestDeadline.requestId));
  const byRequest = new Map<string, typeof rows>();
  rows.forEach((row) => {
    byRequest.set(row.requestId, [...(byRequest.get(row.requestId) ?? []), row]);
  });
  return new Map(
    [...byRequest].map(([requestId, found]) => {
      const current = found.find((row) => row.current !== null);
      const deadlines = DEADLINE_KINDS.flatMap((kind) => {
        const row = found.find((each) => each.kind === kind);
        return row
          ? [
              {
                kind,
                status: deadlineStatus(
                  {
                    state: row.state,
                    dueAt: row.dueAt?.getTime() ?? null,
                    soonAt: row.soonAt?.getTime() ?? null,
                  },
                  now,
                ),
                dueAt: row.state === 'running' ? row.dueAt : null,
                remainingSeconds: row.remainingSeconds,
                targetMinutes: row.targetMinutes,
                counting: row.counting,
                decidedAt: row.decidedAt,
              },
            ]
          : [];
      });
      return [requestId, { slaName: current?.slaName ?? null, deadlines }];
    }),
  );
}

/**
 * Loads one request's deadlines and how each stands now.
 *
 * @param db - The database.
 * @param requestId - The request, which the caller has checked the reader may read.
 * @param now - Now, in milliseconds (for tests).
 * @returns Its deadlines; none when it has none.
 */
export async function loadDeadlinesOf(
  db: Database,
  requestId: string,
  now: number = Date.now(),
): Promise<RequestDeadlines> {
  return (await loadRequestDeadlines(db, [requestId], now)).get(requestId) ?? NONE;
}
