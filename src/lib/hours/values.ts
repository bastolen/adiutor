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
