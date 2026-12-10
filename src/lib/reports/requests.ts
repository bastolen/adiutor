/**
 * @file What the Requests report on Reports counts, worked out from the
 * counts the service reads: per month, the requests raised, solved,
 * cancelled and reopened, and how many were open at the month's end. A
 * request starts active, solving or cancelling one closes it (a change from
 * an active status to done or cancelled), and reopening one makes it active
 * again (from a closed status to an active one); a change between done and
 * cancelled leaves it closed, so it counts in neither. So the requests open
 * at a month's end are always those open at its start, plus those raised
 * and reopened, minus those solved and cancelled. Pure: free of zod and of
 * server code.
 */

/** How many requests were raised, solved, cancelled and reopened in a stretch of time. */
export interface RequestCounts {
  /** Requests raised. */
  raised: number;
  /** Changes from an active status to done. */
  solved: number;
  /** Changes from an active status to cancelled. */
  cancelled: number;
  /** Changes from a closed status (done or cancelled) back to an active one. */
  reopened: number;
}

/** The counts of a stretch of time, with how many requests were open at its end. */
export interface RequestTotals extends RequestCounts {
  /** The requests in an active status at its end. */
  openAtEnd: number;
}

/**
 * Counts of nothing.
 *
 * @returns Nothing raised, solved, cancelled or reopened.
 */
export function emptyRequestCounts(): RequestCounts {
  return { raised: 0, solved: 0, cancelled: 0, reopened: 0 };
}

/**
 * Adds counts to others.
 *
 * @param into - The counts to add to, which it changes.
 * @param counts - The counts to add.
 * @returns `into`.
 */
export function addRequestCounts(into: RequestCounts, counts: RequestCounts): RequestCounts {
  Object.assign(into, {
    raised: into.raised + counts.raised,
    solved: into.solved + counts.solved,
    cancelled: into.cancelled + counts.cancelled,
    reopened: into.reopened + counts.reopened,
  });
  return into;
}

/**
 * How counts change the number of open requests: up by those raised and
 * reopened, down by those solved and cancelled.
 *
 * @param counts - The counts.
 * @returns The change.
 */
export function openChange(counts: RequestCounts): number {
  return counts.raised + counts.reopened - counts.solved - counts.cancelled;
}

/**
 * Each month's counts with the requests open at its end, from how many were
 * open before the first of them.
 *
 * @param openBefore - The requests open when the first month began.
 * @param months - Each month (`YYYY-MM`), oldest first.
 * @param counts - Each month's counts; a month without any counts nothing.
 * @returns Each month with its counts and the requests open at its end, oldest first.
 */
export function monthTotals(
  openBefore: number,
  months: readonly string[],
  counts: ReadonlyMap<string, RequestCounts>,
): ({ month: string } & RequestTotals)[] {
  let open = openBefore;
  return months.map((month) => {
    const ofMonth = counts.get(month) ?? emptyRequestCounts();
    open += openChange(ofMonth);
    return { month, ...ofMonth, openAtEnd: open };
  });
}

/**
 * The counts of a period, every month or one of them, with the requests
 * open at its end.
 *
 * @param openBefore - The requests open when the first month began.
 * @param months - Each month (`YYYY-MM`), oldest first.
 * @param counts - Each month's counts; a month without any counts nothing.
 * @param month - The one month of the period, or `null` for every month.
 * @returns The period's counts, and the requests open at its end.
 */
export function periodTotals(
  openBefore: number,
  months: readonly string[],
  counts: ReadonlyMap<string, RequestCounts>,
  month: string | null,
): RequestTotals {
  const totals = emptyRequestCounts();
  let openAtEnd = openBefore;
  monthTotals(openBefore, months, counts).forEach((row) => {
    if (month === null || row.month === month) {
      addRequestCounts(totals, row);
      openAtEnd = row.openAtEnd;
    }
  });
  return { ...totals, openAtEnd };
}

/**
 * Whether counts hold nothing: no request raised, solved, cancelled or reopened.
 *
 * @param counts - The counts.
 * @returns Whether they're all zero.
 */
export function countsNothing(counts: RequestCounts): boolean {
  return counts.raised + counts.solved + counts.cancelled + counts.reopened === 0;
}
