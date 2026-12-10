/**
 * @file Which logged time a company's people see (decision 0069), as pure
 * rules: the time that counts and the time the staff show them, from the
 * first day of the company's reserved hours (the earliest first day of its
 * bundles that aren't removed). The database applies the same rule in one
 * SQL condition (`seenByCompany` in `src/server/hours/company-time.ts`);
 * these rules are for the bundle dialog, which says how many entries a new
 * first day lets the company see.
 */

/** How many entries of time a company would see on a day, once its reserved hours cover it. */
export interface DayEntries {
  /** The day, `YYYY-MM-DD`. */
  day: string;
  /** The entries worked that day that count or are shown to the company, removed ones left out. */
  entries: number;
}

/**
 * The first day of a company's reserved hours: the earliest of its bundles'
 * first days.
 *
 * @param firstDays - The first days of its bundles that aren't removed, `YYYY-MM-DD`.
 * @returns The earliest, or `null` without a bundle.
 */
export function firstHoursDay(firstDays: readonly string[]): string | null {
  return firstDays.reduce<string | null>(
    (first, day) => (first === null || day < first ? day : first),
    null,
  );
}

/**
 * How many more entries a company sees when the first day of its reserved
 * hours moves earlier: those worked from the new first day to the day before
 * the old one, or all of them from the new first day when it had no bundle.
 * None when the first day doesn't move earlier.
 *
 * @param days - The entries per day it would see.
 * @param from - The new first day, `YYYY-MM-DD`.
 * @param before - The first day until now, or `null` without a bundle.
 * @returns How many entries it gets to see.
 */
export function entriesNewlySeen(
  days: readonly DayEntries[],
  from: string,
  before: string | null,
): number {
  return days.reduce(
    (sum, { day, entries }) =>
      day >= from && (before === null || day < before) ? sum + entries : sum,
    0,
  );
}
