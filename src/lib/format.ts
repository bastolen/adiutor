/**
 * @file Formatting for dates, times, durations and lists of names shown in
 * the UI and in emails, in the reader's language and time zone. Server
 * Components pass the request's locale and zone (`getLocale()` and
 * `getTimeZone()`, or `useLocale()` and `useTimeZone()`), client components
 * the provider's (`useLocale()` and `useTimeZone()`), and emails the
 * recipient's (`recipientLocale`, `recipientTimeZone`). A page shows a time
 * without its zone (it's the reader's own); an email or a text that's copied
 * names it (`zoneName`), since it's read elsewhere. See docs/i18n.md,
 * "Formatting".
 */
import type { Locale } from './i18n/locales';

/** Date format: day, short month, year (e.g. "Oct 23, 2026" or "23 okt 2026"). */
const DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
};

/**
 * Date and time format (e.g. "Oct 23, 2026, 2:05 PM"). Separate fields
 * rather than `dateStyle`, which can't be combined with `timeZoneName`.
 */
const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  ...DATE_OPTIONS,
  hour: 'numeric',
  minute: '2-digit',
};

/** Time format, for a moment later today (e.g. "2:05 PM" or "14:05"). */
const TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  hour: 'numeric',
  minute: '2-digit',
};

/** How a time is shown besides its language and zone. */
export interface TimeFormatOptions {
  /**
   * Whether to name the zone ("2:05 PM CET"): for emails and texts that are
   * copied, which are read elsewhere. Pages leave it out.
   */
  zoneName?: boolean;
}

/** The formatters made so far, by language, zone and kind, since creating one is slow. */
const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * The formatter of a kind of date or time, in a language and zone.
 *
 * @param kind - Which format: a date, a date and time, or a time.
 * @param locale - The reader's language.
 * @param timeZone - The reader's zone.
 * @param zoneName - Whether it names the zone.
 * @returns The formatter.
 */
function dateTimeFormat(
  kind: 'date' | 'dateTime' | 'time',
  locale: Locale,
  timeZone: string,
  zoneName = false,
): Intl.DateTimeFormat {
  const key = `${kind}|${locale}|${timeZone}|${String(zoneName)}`;
  let format = dateTimeFormats.get(key);
  if (!format) {
    const options = { date: DATE_OPTIONS, dateTime: DATE_TIME_OPTIONS, time: TIME_OPTIONS }[kind];
    format = new Intl.DateTimeFormat(locale, {
      ...options,
      timeZone,
      ...(zoneName ? { timeZoneName: 'short' } : {}),
    });
    dateTimeFormats.set(key, format);
  }
  return format;
}

/** Relative time formatters, e.g. "5 minutes ago" or "yesterday", by language. */
const relativeFormats = new Map<Locale, Intl.RelativeTimeFormat>();

/**
 * Formats a date for display: the day it is in the reader's zone.
 *
 * @param date - The moment.
 * @param locale - The reader's language.
 * @param timeZone - The reader's zone.
 * @returns The formatted date, e.g. "Oct 23, 2026".
 */
export default function formatDate(date: Date, locale: Locale, timeZone: string): string {
  return dateTimeFormat('date', locale, timeZone).format(date);
}

/** Calendar day format: weekday, day, short month, year (e.g. "Fri, Dec 25, 2026"). */
const CALENDAR_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
  ...DATE_OPTIONS,
  weekday: 'short',
  timeZone: 'UTC',
};

/** Calendar day formatters, by language. */
const calendarDayFormats = new Map<Locale, Intl.DateTimeFormat>();

/**
 * Formats a day of the calendar, which belongs to no zone (a closed day:
 * "25 December" is the same day for every reader), with its weekday.
 *
 * @param day - The day, `YYYY-MM-DD`.
 * @param locale - The reader's language.
 * @returns The formatted day, e.g. "Fri, Dec 25, 2026".
 */
export function formatCalendarDay(day: string, locale: Locale): string {
  let format = calendarDayFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, CALENDAR_DAY_OPTIONS);
    calendarDayFormats.set(locale, format);
  }
  return format.format(new Date(`${day}T00:00:00Z`));
}

/**
 * Formats a clock time that belongs to no day (business hours), as the
 * reader's language writes times.
 *
 * @param minutes - Minutes after midnight.
 * @param locale - The reader's language.
 * @returns The formatted time, e.g. "9:00 AM" or "09:00".
 */
export function formatClockTime(minutes: number, locale: Locale): string {
  return dateTimeFormat('time', locale, 'UTC').format(new Date(Date.UTC(2026, 0, 5, 0, minutes)));
}

/** Month formats by locale, made once each. */
const monthFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * Names a month that belongs to no zone (an SLA report's, already in the
 * default time zone), as the reader's language writes it.
 *
 * @param month - The month, `YYYY-MM`.
 * @param locale - The reader's language.
 * @returns The month, e.g. "November 2026".
 */
export function formatMonth(month: string, locale: Locale): string {
  let format = monthFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    monthFormats.set(locale, format);
  }
  return format.format(new Date(`${month}-01T00:00:00Z`));
}

/** Short month formats by locale, made once each. */
const shortMonthFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * Names a month that belongs to no zone in short, as a graph's axis shows
 * it; its tooltip names it in full ({@link formatMonth}).
 *
 * @param month - The month, `YYYY-MM`.
 * @param locale - The reader's language.
 * @returns The month, e.g. "Nov".
 */
export function formatShortMonth(month: string, locale: Locale): string {
  let format = shortMonthFormats.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
    shortMonthFormats.set(locale, format);
  }
  return format.format(new Date(`${month}-01T00:00:00Z`));
}

/**
 * Names a day of the week in the reader's language.
 *
 * @param day - The day, numbered from Monday (1) to Sunday (7).
 * @param locale - The reader's language.
 * @param width - `long` ("Monday") or `short` ("Mon").
 * @returns The day's name.
 */
export function formatWeekday(
  day: number,
  locale: Locale,
  width: 'long' | 'short' = 'long',
): string {
  // 5 January 2026 was a Monday.
  return new Intl.DateTimeFormat(locale, { weekday: width, timeZone: 'UTC' }).format(
    new Date(Date.UTC(2026, 0, 4 + day)),
  );
}

/**
 * Formats a date and time for display, in the reader's zone.
 *
 * @param date - The moment.
 * @param locale - The reader's language.
 * @param timeZone - The reader's zone.
 * @param options - How to show it.
 * @param options.zoneName - Whether to name the zone (emails and copied text).
 * @returns The formatted moment, e.g. "Oct 23, 2026, 2:05 PM", or "…2:05 PM CET" with the zone.
 */
export function formatDateTime(
  date: Date,
  locale: Locale,
  timeZone: string,
  { zoneName = false }: TimeFormatOptions = {},
): string {
  return dateTimeFormat('dateTime', locale, timeZone, zoneName).format(date);
}

/**
 * Formats the time of a moment later today, in the reader's zone, e.g. when
 * signing in as someone ends (within the hour, so the date would only add
 * noise).
 *
 * @param date - The moment.
 * @param locale - The reader's language.
 * @param timeZone - The reader's zone.
 * @param options - How to show it.
 * @param options.zoneName - Whether to name the zone (emails and copied text).
 * @returns The formatted time, e.g. "2:05 PM", or "2:05 PM CET" with the zone.
 */
export function formatTime(
  date: Date,
  locale: Locale,
  timeZone: string,
  { zoneName = false }: TimeFormatOptions = {},
): string {
  return dateTimeFormat('time', locale, timeZone, zoneName).format(date);
}

/**
 * Whether two moments fall on the same day in a zone.
 *
 * @param a - One moment.
 * @param b - The other.
 * @param timeZone - The zone whose days count.
 * @returns Whether it's the same day there.
 */
export function isSameDay(a: Date, b: Date, timeZone: string): boolean {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return day.format(a) === day.format(b);
}

/** Units for {@link formatRelative}, each with its length in seconds and how long it's used. */
const RELATIVE_UNITS: readonly [Intl.RelativeTimeFormatUnit, number, number][] = [
  ['minute', 60, 60 * 60],
  ['hour', 60 * 60, 24 * 60 * 60],
  ['day', 24 * 60 * 60, 7 * 24 * 60 * 60],
];

/**
 * Formats how long ago something happened: "just now" (the caller's
 * translation), "5 minutes ago", "3 hours ago", "yesterday", "4 days ago",
 * then the date.
 *
 * @param date - When it happened.
 * @param locale - The reader's language.
 * @param timeZone - The reader's zone, for the date after a week.
 * @param options - How to say it.
 * @param options.justNow - What to say for the last minute, e.g. "just now".
 * @param options.now - The current time. Defaults to now.
 * @returns The wording.
 */
export function formatRelative(
  date: Date,
  locale: Locale,
  timeZone: string,
  { justNow, now = new Date() }: { justNow: string; now?: Date },
): string {
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) {
    return justNow;
  }
  const unit = RELATIVE_UNITS.find(([, , until]) => seconds < until);
  if (!unit) {
    return formatDate(date, locale, timeZone);
  }
  const [name, length] = unit;
  const format =
    relativeFormats.get(locale) ?? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  relativeFormats.set(locale, format);
  return format.format(-Math.floor(seconds / length), name);
}

/** A minute in milliseconds. */
const MINUTE = 60_000;

/** The units a duration is said in, with how many minutes each one is. */
const DURATION_UNITS = { minute: 1, hour: 60, day: 24 * 60 } as const;

/** A duration's unit. */
type DurationUnit = keyof typeof DURATION_UNITS;

/** Formatters of a number of minutes, hours or days ("2 hours"), per language and unit. */
const durationFormats = new Map<string, Intl.NumberFormat>();

/**
 * Formats how long something took, in whole minutes, hours or days: minutes
 * up to an hour, hours up to two days, days after that. Never less than a
 * minute.
 *
 * @param milliseconds - How long it took.
 * @param locale - The reader's language.
 * @returns E.g. "45 minutes", "2 hours", "3 days".
 */
export function formatDuration(milliseconds: number, locale: Locale): string {
  const minutes = Math.max(1, Math.round(milliseconds / MINUTE));
  let unit: DurationUnit = 'day';
  if (minutes < DURATION_UNITS.hour) {
    unit = 'minute';
  } else if (minutes < 2 * DURATION_UNITS.day) {
    unit = 'hour';
  }
  const key = `${locale}:${unit}`;
  const format =
    durationFormats.get(key) ??
    new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' });
  durationFormats.set(key, format);
  return format.format(Math.round(minutes / DURATION_UNITS[unit]));
}

/** List formats by locale, made once each. */
const listFormats = new Map<string, Intl.ListFormat>();

/**
 * Joins names into one list the way the reader's language does ("Sam and
 * Morgan", "Sam, Morgan and Robin"), to go into a sentence as one argument.
 *
 * @param items - The names, in the order to show them.
 * @param locale - The reader's language.
 * @returns The list, e.g. "Sam Support and Morgan Manager".
 */
export function formatList(items: readonly string[], locale: Locale): string {
  const format =
    listFormats.get(locale) ?? new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' });
  listFormats.set(locale, format);
  return format.format(items);
}

/** Formats of a custom field's numbers by locale, made once each. */
const fieldNumberFormats = new Map<string, Intl.NumberFormat>();

/**
 * Formats a custom field's number the way the reader's language writes it
 * ("1,234.5", "1.234,5"), from its written form (`fieldNumber`) and without
 * losing a digit: the text goes to the formatter as it is, never through a
 * JavaScript number, which keeps only about 16 digits.
 *
 * @param written - The number in its written form, e.g. `1234.5`.
 * @param locale - The reader's language.
 * @returns The number as the reader writes it.
 */
export function formatFieldNumber(written: `${number}`, locale: Locale): string {
  const format =
    fieldNumberFormats.get(locale) ?? new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  fieldNumberFormats.set(locale, format);
  return format.format(written);
}

/** The units a file's size is shown in, with how many bytes each holds (decimal, as file managers show sizes). */
const SIZE_UNITS = [
  { unit: 'byte', bytes: 1 },
  { unit: 'kilobyte', bytes: 1000 },
  { unit: 'megabyte', bytes: 1000 ** 2 },
  { unit: 'gigabyte', bytes: 1000 ** 3 },
] as const;

/** Size formats by locale, unit and precision, made once each. */
const sizeFormats = new Map<string, Intl.NumberFormat>();

/**
 * Formats a file's size in the largest unit it fills, the way the reader's
 * language writes it: one decimal below 10 of a unit, none above. Bytes are
 * written out, since their short form drops the plural ("14 byte").
 *
 * @param bytes - The size.
 * @param locale - The reader's language.
 * @returns E.g. "512 bytes", "240 kB", "1.2 MB".
 */
export function formatFileSize(bytes: number, locale: Locale): string {
  const { unit, bytes: per } =
    SIZE_UNITS.findLast((candidate) => bytes >= candidate.bytes) ?? SIZE_UNITS[0];
  const value = bytes / per;
  const decimals = unit !== 'byte' && value < 10 ? 1 : 0;
  const key = `${locale}:${unit}:${decimals}`;
  const format =
    sizeFormats.get(key) ??
    new Intl.NumberFormat(locale, {
      style: 'unit',
      unit,
      unitDisplay: unit === 'byte' ? 'long' : 'short',
      maximumFractionDigits: decimals,
    });
  sizeFormats.set(key, format);
  return format.format(value);
}
