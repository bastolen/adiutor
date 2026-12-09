/**
 * @file Lengths of time in hours and minutes, and days of the calendar, as
 * forms send them and pages write them: for SLA times (decision 0061) and
 * the time logged on requests (decision 0066). A day here belongs to no
 * zone, like a date on a wall calendar. Free of zod and of server code, so
 * the database schema, the services and client components can all import it.
 */

/** The minutes in a day, the end of the last minute a clock time can name. */
export const MINUTES_PER_DAY = 24 * 60;

/**
 * Splits a time into whole hours and the minutes left, as the fields show
 * it and the `common.duration.text` message says it.
 *
 * @param total - The time in minutes.
 * @returns Its hours and minutes (90 is 1 hour and 30 minutes).
 */
export function hoursAndMinutes(total: number): { hours: number; minutes: number } {
  return { hours: Math.floor(total / 60), minutes: total % 60 };
}

/** Whole hours as a field sends them: digits only, as many as the field's most hours has. */
const HOURS = /^\d+$/;

/** Minutes as a field sends them: one or two digits. */
const MINUTES = /^\d{1,2}$/;

/**
 * Reads a time from its two fields (`DurationFields`). Both empty is no
 * time; one empty counts as nothing (2 hours and no minutes is 2 hours).
 *
 * @param hours - The hours as typed.
 * @param minutes - The minutes as typed.
 * @param maxHours - The most whole hours the field takes.
 * @returns The time in minutes, `null` for none, or `undefined` when it isn't a time: hours from 0
 *   to `maxHours`, with no more digits than `maxHours` has, and minutes from 0 to 59, at least a
 *   minute in all.
 */
export function minutesFromFields(
  hours: string,
  minutes: string,
  maxHours: number,
): number | null | undefined {
  const [h, m] = [hours.trim(), minutes.trim()];
  if (h === '' && m === '') {
    return null;
  }
  const hoursOff = h !== '' && (h.length > String(maxHours).length || !HOURS.test(h));
  if (hoursOff || (m !== '' && !MINUTES.test(m))) {
    return undefined;
  }
  const [wholeHours, rest] = [Number(h || '0'), Number(m || '0')];
  if (wholeHours > maxHours || rest > 59 || wholeHours * 60 + rest < 1) {
    return undefined;
  }
  return wholeHours * 60 + rest;
}

/** The form of a calendar day, `YYYY-MM-DD`, as a date field sends it. */
const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Checks whether a text is a day of the calendar, as a date field sends it
 * (`2026-12-25`): the form, and a day that exists (no 31 April).
 *
 * @param text - The text.
 * @returns Whether it's a day.
 */
export function isCalendarDay(text: string): boolean {
  const match = CALENDAR_DAY.exec(text);
  if (!match) {
    return false;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * The day a moment is in a time zone, as a calendar day. Days written this
 * way compare as texts: the later day is the greater text.
 *
 * @param timeZone - The zone.
 * @param at - The moment. Defaults to now.
 * @returns The day, `YYYY-MM-DD`.
 */
export function todayIn(timeZone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}
