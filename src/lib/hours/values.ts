/**
 * @file The values of logged time (decision 0066): how a logged time is
 * rounded up, how long one entry may be, and the earliest day it may be
 * for. Free of zod and of server code, so the database schema, the services
 * and client components can all import it.
 */

/**
 * The minutes a logged time is rounded up to, one setting for the whole of
 * Adiutor (`hours.rounding`): to the minute, or up to the next 5, 10, 15 or
 * 30 minutes. Each entry keeps the rounding it was logged with, so a changed
 * setting is for new entries only.
 */
export const TIME_ROUNDINGS = [1, 5, 10, 15, 30] as const;

/**
 * What a request that was deleted for good was, on the time kept from it
 * (decision 0099): a company's, or an internal one. Kept apart from the
 * company itself, which can be deleted too, so its time never passes for
 * time on internal requests.
 */
export const DELETED_TIME_SOURCES = ['company', 'internal'] as const;

/** What a deleted request was, on the time kept from it. */
export type DeletedTimeSource = (typeof DELETED_TIME_SOURCES)[number];

/** One rounding (see {@link TIME_ROUNDINGS}). */
export type TimeRounding = (typeof TIME_ROUNDINGS)[number];

/** The rounding until a staff Admin chooses another: to the minute, which rounds nothing. */
export const DEFAULT_TIME_ROUNDING: TimeRounding = 1;

/**
 * Checks whether a value is a rounding.
 *
 * @param value - The value, e.g. a number from a form.
 * @returns Whether it's one of {@link TIME_ROUNDINGS}.
 */
export function isTimeRounding(value: unknown): value is TimeRounding {
  return (TIME_ROUNDINGS as readonly unknown[]).includes(value);
}

/** The most hours one entry of logged time may have: a whole day. */
export const TIME_MAX_HOURS = 24;

/**
 * The most minutes one entry may have, typed and rounded alike: every
 * rounding divides a day, so rounding up never goes past it.
 */
export const TIME_MAX_MINUTES = TIME_MAX_HOURS * 60;

/**
 * The earliest day time may be logged for. Long before anyone logs time in
 * Adiutor, and a year typed with two digits (`0026`) comes before it, so
 * that slip is refused rather than stored as time nobody counts.
 */
export const TIME_EARLIEST_DAY = '2000-01-01';

/** The most hours one bundle of reserved hours may have (decision 0068). */
export const BUNDLE_MAX_HOURS = 9999;

/** The most minutes one bundle may have: {@link BUNDLE_MAX_HOURS} and not a minute more. */
export const BUNDLE_MAX_MINUTES = BUNDLE_MAX_HOURS * 60;

/**
 * The most bundles a company may have that aren't removed: far more than
 * anyone reserves, and a bound on the work every balance does.
 */
export const BUNDLES_MAX = 200;

/**
 * The latest day a bundle may start or end on: far enough for any bundle,
 * and a year typed with too many digits is refused rather than stored.
 */
export const BUNDLE_LATEST_DAY = '2099-12-31';

/**
 * Whether a day may be a bundle's first or last day: from
 * {@link TIME_EARLIEST_DAY} to {@link BUNDLE_LATEST_DAY}.
 *
 * @param day - The day, `YYYY-MM-DD`.
 * @returns Whether it's in that range.
 */
export function isBundleDay(day: string): boolean {
  return day >= TIME_EARLIEST_DAY && day <= BUNDLE_LATEST_DAY;
}

/**
 * What changed a bundle of reserved hours, as its versions keep it: adding,
 * changing or removing it.
 */
export const BUNDLE_CHANGES = ['added', 'changed', 'removed'] as const;

/** One kind of change to a bundle. */
export type BundleChange = (typeof BUNDLE_CHANGES)[number];

/** What a company's reserved hours are low below, until a staff Admin sets it: 2 hours. */
export const DEFAULT_LOW_MINUTES = 120;

/** The most hours the low limit may be. */
export const LOW_MAX_HOURS = 999;

/** The most minutes the low limit may be: {@link LOW_MAX_HOURS} and not a minute more. */
export const LOW_MAX_MINUTES = LOW_MAX_HOURS * 60;

/**
 * Rounds a logged time up to the rounding: 7 minutes is 15 with a rounding
 * of 15, and 15 stays 15.
 *
 * @param minutes - The time as typed, in whole minutes.
 * @param rounding - The rounding.
 * @returns The time it counts as, in minutes.
 */
export function roundUpMinutes(minutes: number, rounding: TimeRounding): number {
  return Math.ceil(minutes / rounding) * rounding;
}
