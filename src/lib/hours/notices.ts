/**
 * @file The emails about a company's reserved hours (decision 0071): which
 * there are, the setting that switches each on or off for the whole of
 * Adiutor, when a fall to low or used up is news (only when logged time
 * caused it), and when a bundle is about to expire. Free of zod and of
 * server code, so the settings, the services and the settings form can all
 * import it.
 */
import type { HoursLevel } from './balance';

/**
 * The emails about reserved hours: running low, used up, a bundle about to
 * expire, and hours added. Each has its own switch in Settings.
 */
export const HOURS_NOTICE_KINDS = ['low', 'usedUp', 'expiring', 'added'] as const;

/** One email about reserved hours (see {@link HOURS_NOTICE_KINDS}). */
export type HoursNoticeKind = (typeof HOURS_NOTICE_KINDS)[number];

/**
 * Who an email about reserved hours is for: one of the company's Admins, or
 * a staff member who keeps reserved hours and chose these emails.
 */
export const HOURS_NOTICE_AUDIENCES = ['company', 'staff'] as const;

/** Who one email about reserved hours is for (see {@link HOURS_NOTICE_AUDIENCES}). */
export type HoursNoticeAudience = (typeof HOURS_NOTICE_AUDIENCES)[number];

/** Whether each email about reserved hours goes out, as Settings has it. */
export type HoursNoticeSwitches = Record<HoursNoticeKind, boolean>;

/** Every email on, as a fresh install has them. */
export const HOURS_NOTICES_ON: HoursNoticeSwitches = {
  low: true,
  usedUp: true,
  expiring: true,
  added: true,
};

/**
 * The switches a form's ticked emails make: on for each one ticked, off for
 * the rest, and nothing for a value that isn't one of them.
 *
 * @param ticked - The ticked values, as the form sent them.
 * @returns Whether each email goes out.
 */
export function hoursNoticeSwitches(ticked: readonly string[]): HoursNoticeSwitches {
  return {
    low: ticked.includes('low'),
    usedUp: ticked.includes('usedUp'),
    expiring: ticked.includes('expiring'),
    added: ticked.includes('added'),
  };
}

/** How many days before its last day a bundle that has hours left is told of as about to expire. */
export const EXPIRY_NOTICE_DAYS = 30;

/** What the emails saw of a company's reserved hours: how its balance stood, and its counted time. */
export interface HoursSeen {
  /** How its balance stood (`hoursLevel`). */
  level: HoursLevel;
  /** The counted minutes logged on its requests in all, the removed ones left out. */
  countedMinutes: number;
}

/**
 * Whether a company's balance fell to low or used up since it was last seen,
 * and logged time caused it: low after enough, used up after enough or low,
 * and more counted time logged than before. A fall without more counted time
 * (hours that expired, a bundle that hasn't started, a smaller or removed
 * bundle, a higher low limit) tells nobody, and neither does the first time a
 * company is seen.
 *
 * @param before - What was seen last time, or `null` the first time.
 * @param now - What's seen now.
 * @returns The email to send, or `null`.
 */
export function levelNews(
  before: HoursSeen | null,
  now: HoursSeen,
): Extract<HoursNoticeKind, 'low' | 'usedUp'> | null {
  if (before === null || now.countedMinutes <= before.countedMinutes) {
    return null;
  }
  if (now.level === 'low' && before.level === 'enough') {
    return 'low';
  }
  if (now.level === 'usedUp' && (before.level === 'enough' || before.level === 'low')) {
    return 'usedUp';
  }
  return null;
}

/**
 * The day a number of days after another, as calendar days.
 *
 * @param day - The day, `YYYY-MM-DD`.
 * @param days - How many days later.
 * @returns That day, `YYYY-MM-DD`.
 */
function daysAfter(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * Whether a bundle's last day is near enough to tell of it: today, or
 * within the next {@link EXPIRY_NOTICE_DAYS} days.
 *
 * @param endsOn - The bundle's last day, `YYYY-MM-DD`, or `null` when it doesn't end.
 * @param today - Today in Adiutor's default time zone, `YYYY-MM-DD`.
 * @returns Whether it's about to expire.
 */
export function expiresSoon(endsOn: string | null, today: string): boolean {
  return endsOn !== null && endsOn >= today && endsOn <= daysAfter(today, EXPIRY_NOTICE_DAYS);
}
