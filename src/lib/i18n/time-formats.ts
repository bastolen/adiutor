/**
 * @file Time formats: the two clocks a time of day can be written with, what
 * the platform's default may be, the cookie that tells the server which one a
 * browser shows, and the rule that decides which one a reader gets. Free of
 * server code, so the database schema, Better Auth's config, the services and
 * client components can import it. See docs/i18n.md, "Time format".
 */
import { cookieValue } from '../request/cookie-value';
import type { Locale } from './locales';

/** The clocks a person can choose: 12-hour ("2:05 PM") and 24-hour ("14:05"). */
export const TIME_FORMATS = ['12h', '24h'] as const;

/** One of the {@link TIME_FORMATS}. */
export type TimeFormat = (typeof TIME_FORMATS)[number];

/**
 * What the default time format may be: Automatic, which writes a time as each
 * reader's language does (12-hour in English (US), 24-hour in Dutch and
 * Spanish), or one clock for every language.
 */
export const DEFAULT_TIME_FORMATS = ['auto', ...TIME_FORMATS] as const;

/** One of the {@link DEFAULT_TIME_FORMATS}: how times are written for a reader. */
export type DefaultTimeFormat = (typeof DEFAULT_TIME_FORMATS)[number];

/** The default time format until a staff Admin chooses another. */
export const FIRST_DEFAULT_TIME_FORMAT: DefaultTimeFormat = '24h';

/**
 * The cookie that tells the server which clock this browser shows. It mirrors
 * the signed-in account's own choice: set at sign-in and whenever the choice
 * is saved, and removed for an account that follows the default and at
 * sign-out. It isn't `HttpOnly`: the last-resort error page
 * (`src/app/global-error.tsx`) reads it in the browser. It holds nothing but a
 * time format, checked with {@link isTimeFormat} wherever it's read.
 */
export const TIME_FORMAT_COOKIE = 'adiutor.time-format';

/**
 * Whether a value is a clock a person can choose.
 *
 * @param value - The value, e.g. from the database, a form or a cookie.
 * @returns Whether it's one of the {@link TIME_FORMATS}.
 */
export function isTimeFormat(value: unknown): value is TimeFormat {
  return TIME_FORMATS.some((format) => format === value);
}

/**
 * The clock a time format shows in a language: its own, and for Automatic the
 * language's.
 *
 * @param timeFormat - The time format.
 * @param locale - The reader's language.
 * @returns `12h` or `24h`.
 */
export function clockOf(timeFormat: DefaultTimeFormat, locale: Locale): TimeFormat {
  if (timeFormat !== 'auto') {
    return timeFormat;
  }
  const { hourCycle } = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions();
  return hourCycle === 'h11' || hourCycle === 'h12' ? '12h' : '24h';
}

/**
 * The time format cookie's value in the browser.
 *
 * @param cookies - `document.cookie`.
 * @returns The clock it holds, or `null` when it isn't there or holds anything else.
 */
export function timeFormatCookieValue(cookies: string | null | undefined): TimeFormat | null {
  const value = cookieValue(cookies, TIME_FORMAT_COOKIE);
  return isTimeFormat(value) ? value : null;
}
