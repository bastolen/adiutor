/**
 * @file The values of SLAs (decision 0061): the ways an SLA's times are
 * counted, how long a time may be, and the business hours and their working
 * days. Free of zod and of server code, so the database schema, the services
 * and client components can all import it. The hours and minutes a time is
 * written as, and calendar days, are in `src/lib/calendar.ts`.
 */

/**
 * How an SLA's times for a request type are counted: every hour of every
 * day, every hour of the working days, or only the business hours of the
 * working days. The working days and the business hours are one setting for
 * all the staff (`slas.business_hours`), and closed days count for neither
 * of the last two.
 */
export const SLA_COUNTINGS = ['all_days', 'working_days', 'business_hours'] as const;

/** One way of counting an SLA's times (see {@link SLA_COUNTINGS}). */
export type SlaCounting = (typeof SLA_COUNTINGS)[number];

/**
 * Checks whether a value is a way of counting an SLA's times.
 *
 * @param value - The value, e.g. from a form.
 * @returns Whether it's one of {@link SLA_COUNTINGS}.
 */
export function isSlaCounting(value: unknown): value is SlaCounting {
  return (SLA_COUNTINGS as readonly unknown[]).includes(value);
}

/** The most hours a response or resolution time may have. */
export const SLA_MAX_HOURS = 999;

/** The shortest response or resolution time, in minutes. */
export const SLA_MIN_MINUTES = 1;

/** The longest response or resolution time, in minutes: 999 hours and 59 minutes. */
export const SLA_MAX_MINUTES = SLA_MAX_HOURS * 60 + 59;

/** The days of the week, numbered as ISO 8601 does: Monday is 1 and Sunday 7. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

/** A day of the week (see {@link WEEKDAYS}). */
export type Weekday = (typeof WEEKDAYS)[number];

/**
 * Checks whether a value is a day of the week, numbered from Monday (1).
 *
 * @param value - The value.
 * @returns Whether it's one of {@link WEEKDAYS}.
 */
export function isWeekday(value: unknown): value is Weekday {
  return (WEEKDAYS as readonly unknown[]).includes(value);
}

/**
 * The staff's business hours: one opening and one closing time, the same on
 * every working day, in the default time zone. The working days are also the
 * days "Working days" counts, all day.
 */
export interface BusinessHours {
  /** When the staff open, in minutes after midnight (540 is 09:00). */
  opensAt: number;
  /** When they close, in minutes after midnight; always after {@link BusinessHours.opensAt}. */
  closesAt: number;
  /** The working days, from Monday on, at least one. */
  workingDays: readonly Weekday[];
}

/** The business hours until a staff Admin sets others: 09:00 to 17:00, Monday to Friday. */
export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  opensAt: 9 * 60,
  closesAt: 17 * 60,
  workingDays: [1, 2, 3, 4, 5],
};

/** What can be wrong with business hours as a whole (each time on its own is checked as it's read). */
export type BusinessHoursProblem = 'closes_before_opens' | 'no_working_days';

/**
 * Says what's wrong with business hours: a closing time that isn't after
 * the opening time (business hours never run past midnight), or no working
 * day at all, which would leave nothing to count.
 *
 * @param hours - The business hours.
 * @returns The problem, or `null` when they hold together.
 */
export function businessHoursProblem(hours: BusinessHours): BusinessHoursProblem | null {
  if (hours.closesAt <= hours.opensAt) {
    return 'closes_before_opens';
  }
  if (hours.workingDays.length === 0) {
    return 'no_working_days';
  }
  return null;
}

/** The form of a clock time, `HH:MM` on a 24-hour clock, as a time field sends it. */
const CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Reads a clock time.
 *
 * @param text - The time, e.g. `09:30` from a time field.
 * @returns Its minutes after midnight, or `null` when it isn't a time on a 24-hour clock.
 */
export function minutesOfClockTime(text: string): number | null {
  const match = CLOCK_TIME.exec(text.trim());
  if (!match) {
    return null;
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

/** The longest text read as a typed time: more than any way of writing one needs. */
const MAX_TYPED_TIME = 20;

/**
 * The ways people type a time, without its spaces: the hour, its minutes
 * after a separator (`9:30`, `9.30`, `9u30`, `9h30`) or right behind it
 * (`930`), and the half of the day (`am`, `a.m.`). Its groups: the hour, the
 * minutes either way, and `a` or `p`.
 */
const TYPED_TIME = /^(\d{1,2})(?:[:.uh](\d{2})|(\d{2}))?(?:uur|u|h)?(?:([ap])\.?m\.?)?$/;

/**
 * Reads a time as someone typed it, on a 12- or 24-hour clock whichever they
 * chose: `9`, `930`, `9.30`, `9u30`, `21:30`, `9:30 PM` or `9:30 p. m.`.
 *
 * @param text - What was typed.
 * @returns Its minutes after midnight, or `null` when it isn't a time.
 */
export function minutesOfTypedTime(text: string): number | null {
  if (text.length > MAX_TYPED_TIME) {
    return null;
  }
  const match = TYPED_TIME.exec(text.toLowerCase().replace(/\s/g, ''));
  if (!match) {
    return null;
  }
  const hour = Number(match[1]);
  const minutes = Number(match[2] ?? match[3] ?? 0);
  const half = match[4];
  if (minutes > 59) {
    return null;
  }
  if (!half) {
    return hour > 23 ? null : hour * 60 + minutes;
  }
  // On a 12-hour clock the half starts at 12: 12 AM is midnight, 12 PM noon.
  if (hour < 1 || hour > 12) {
    return null;
  }
  return ((hour % 12) + (half === 'p' ? 12 : 0)) * 60 + minutes;
}

/**
 * Writes minutes after midnight as a clock time, for a time field.
 *
 * @param minutes - Minutes after midnight, from 0 to 1439.
 * @returns The time, e.g. `09:30`.
 */
export function clockTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
