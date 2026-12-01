/**
 * @file Counting SLA time (decision 0061): which stretches of time count
 * for a way of counting (every hour, the working days whole, or only the
 * business hours of the working days, without closed days), how much counts
 * between two moments, and the moment a given amount has counted. Days and
 * hours are the default time zone's, worked out with `Intl` only, so a day
 * that daylight saving time makes 23 or 25 hours long counts as long as it
 * really is. Moments are milliseconds since the epoch, like `Date.getTime()`.
 * Free of zod and of server code.
 */
import type { BusinessHours, SlaCounting, Weekday } from './values';

/** The calendar SLA time is counted with. */
export interface WorkCalendar {
  /** The zone its days and hours are in: the default time zone. */
  timeZone: string;
  /** The business hours and working days. */
  hours: BusinessHours;
  /** The closed days, `YYYY-MM-DD`. */
  closedDays: ReadonlySet<string>;
}

/** A stretch of time, from its start up to (not including) its end; an open end is `Infinity`. */
export type Stretch = readonly [start: number, end: number];

/** The most days a count walks: five years, so a calendar of nothing but closed days ends. */
const MAX_DAYS = 5 * 366;

/** Twelve hours: further than any zone's offset changes at once. */
const HALF_DAY = 12 * 60 * 60_000;

/** A day of the calendar, as numbers. */
interface CalendarDate {
  /** The year. */
  year: number;
  /** The month, from 1. */
  month: number;
  /** The day of the month, from 1. */
  day: number;
}

/** The formatters that read a moment's local date and time, by zone (making one is slow). */
const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * The formatter that reads a moment's local date and time in a zone.
 *
 * @param timeZone - The zone.
 * @returns The formatter.
 */
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, format);
  }
  return format;
}

/**
 * A moment's local date and time in a zone, as if it were UTC: the moment
 * plus the zone's offset then, to the second.
 *
 * @param timeZone - The zone.
 * @param moment - The moment.
 * @returns The local wall time, in milliseconds as if in UTC.
 */
function wallTime(timeZone: string, moment: number): number {
  const parts: Record<string, number> = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(moment)) {
    parts[type] = Number(value);
  }
  return Date.UTC(
    parts.year ?? 1970,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
    parts.second ?? 0,
  );
}

/**
 * A zone's offset from UTC at a moment.
 *
 * @param timeZone - The zone.
 * @param moment - The moment.
 * @returns The offset in milliseconds (positive east of Greenwich).
 */
function offsetAt(timeZone: string, moment: number): number {
  const whole = moment - (((moment % 1000) + 1000) % 1000);
  return wallTime(timeZone, whole) - whole;
}

/**
 * The moment a local date and time is in a zone. A time daylight saving
 * time skips (02:30 on the morning clocks go forward) moves forward by the
 * gap; a time it repeats takes the earlier moment.
 *
 * @param timeZone - The zone.
 * @param date - The local date.
 * @param minutes - The local time, in minutes after midnight (1440 is the next midnight).
 * @returns The moment.
 */
export function momentOf(timeZone: string, date: CalendarDate, minutes: number): number {
  const wall = Date.UTC(date.year, date.month - 1, date.day, 0, minutes);
  const before = wall - offsetAt(timeZone, wall - HALF_DAY);
  const after = wall - offsetAt(timeZone, wall + HALF_DAY);
  const fits = [before, after].filter((moment) => wallTime(timeZone, moment) === wall);
  if (fits.length > 0) {
    return Math.min(...fits);
  }
  // Skipped: the same distance after the gap, with the offset from before it.
  return before;
}

/**
 * A moment's local date in a zone.
 *
 * @param timeZone - The zone.
 * @param moment - The moment.
 * @returns The date.
 */
export function localDate(timeZone: string, moment: number): CalendarDate {
  const wall = new Date(wallTime(timeZone, moment));
  return { year: wall.getUTCFullYear(), month: wall.getUTCMonth() + 1, day: wall.getUTCDate() };
}

/**
 * The date after a date.
 *
 * @param date - The date.
 * @returns The next day.
 */
function nextDate(date: CalendarDate): CalendarDate {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

/**
 * A date as a closed day is written.
 *
 * @param date - The date.
 * @returns It, `YYYY-MM-DD`.
 */
function dayKey(date: CalendarDate): string {
  return `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

/**
 * A date's day of the week.
 *
 * @param date - The date.
 * @returns The day, from Monday (1) to Sunday (7).
 */
function weekdayOf(date: CalendarDate): Weekday {
  const day = new Date(Date.UTC(date.year, date.month - 1, date.day)).getUTCDay();
  return (day === 0 ? 7 : day) as Weekday;
}

/**
 * The stretches of time that count, from a moment on, in order: one endless
 * stretch for all days; otherwise each working day that isn't closed, whole
 * or its business hours, for at most five years.
 *
 * @param calendar - The calendar.
 * @param counting - How time is counted.
 * @param from - The moment to start at; a stretch it falls in starts there.
 * @yields {Stretch} Each stretch that counts.
 */
export function* countedStretches(
  calendar: WorkCalendar,
  counting: SlaCounting,
  from: number,
): Generator<Stretch> {
  if (counting === 'all_days') {
    yield [from, Infinity];
    return;
  }
  const { timeZone, hours, closedDays } = calendar;
  let date = localDate(timeZone, from);
  for (let walked = 0; walked < MAX_DAYS; walked += 1) {
    if (hours.workingDays.includes(weekdayOf(date)) && !closedDays.has(dayKey(date))) {
      const [opens, closes] =
        counting === 'working_days' ? [0, 24 * 60] : [hours.opensAt, hours.closesAt];
      const start = Math.max(momentOf(timeZone, date, opens), from);
      const end = momentOf(timeZone, date, closes);
      if (end > start) {
        yield [start, end];
      }
    }
    date = nextDate(date);
  }
}

/**
 * How much time counts between two moments.
 *
 * @param calendar - The calendar.
 * @param counting - How time is counted.
 * @param from - The first moment.
 * @param to - The second; nothing counts when it isn't after the first.
 * @returns The counted time, in milliseconds.
 */
export function countedBetween(
  calendar: WorkCalendar,
  counting: SlaCounting,
  from: number,
  to: number,
): number {
  let counted = 0;
  for (const [start, end] of countedStretches(calendar, counting, from)) {
    if (start >= to) {
      break;
    }
    counted += Math.min(end, to) - start;
  }
  return Math.max(0, counted);
}

/**
 * The moment a given amount of time has counted, from a moment on.
 *
 * @param calendar - The calendar.
 * @param counting - How time is counted.
 * @param from - The moment counting starts.
 * @param amount - How much has to count, in milliseconds (0 is the first moment that counts).
 * @returns The moment, or `null` when it doesn't count that much within five years.
 */
export function afterCounted(
  calendar: WorkCalendar,
  counting: SlaCounting,
  from: number,
  amount: number,
): number | null {
  let left = Math.max(0, amount);
  for (const [start, end] of countedStretches(calendar, counting, from)) {
    if (end - start >= left) {
      return start + left;
    }
    left -= end - start;
  }
  return null;
}
