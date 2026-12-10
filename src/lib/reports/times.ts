/**
 * @file The response and solution times the Requests report shows: the
 * median time from raising a request to the staff's first reply, and to its
 * first change to Done, in clock time (nights, weekends and closed days
 * count), for a month or a row of totals. A median can't be added up from
 * other medians, so the service works out every one in the database; this
 * holds what it reads and how a row is turned into whole minutes. Pure: free
 * of zod and of server code.
 */

/** The medians of a month or a row of totals, in whole minutes; `null` where there's none. */
export interface RequestTimes {
  /**
   * The median time from raising a request to the staff's first reply, for
   * requests the company's side raised; `null` with no such reply.
   */
  firstResponse: number | null;
  /** The median time from raising a request to its first change to Done; `null` with none. */
  solution: number | null;
}

/** The times of a month or a row with no reply and no request done in it. */
export const NO_TIMES: RequestTimes = Object.freeze({ firstResponse: null, solution: null });

/**
 * Whether a month or a row has any time to show.
 *
 * @param times - Its medians.
 * @returns `false` when it has neither a first response nor a solution.
 */
export function timesAnything(times: RequestTimes): boolean {
  return times.firstResponse !== null || times.solution !== null;
}

/**
 * A median as the database gives it, in whole minutes: Postgres works out a
 * fractional one (`percentile_cont`), as a number or as text, and none at
 * all as `null`.
 *
 * @param value - The median, in minutes.
 * @returns It rounded to the nearest minute, or `null` for none.
 */
export function wholeMinutes(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const minutes = Number(value);
  return Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : null;
}
