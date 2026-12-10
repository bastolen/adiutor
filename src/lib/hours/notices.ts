/**
 * @file The emails about a company's reserved hours: which there are, and
 * the setting that switches each on or off for the whole of Adiutor. Free of
 * zod and of server code, so the settings, the services and the settings
 * form can all import it.
 */

/**
 * The emails about reserved hours: running low, used up, a bundle about to
 * expire, and hours added. Each has its own switch in Settings.
 */
export const HOURS_NOTICE_KINDS = ['low', 'usedUp', 'expiring', 'added'] as const;

/** One email about reserved hours (see {@link HOURS_NOTICE_KINDS}). */
export type HoursNoticeKind = (typeof HOURS_NOTICE_KINDS)[number];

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
