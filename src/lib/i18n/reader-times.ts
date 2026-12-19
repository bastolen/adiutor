/**
 * @file The one way pages and components show a time of day: in the reader's
 * language, time zone and time format, with the formats next-intl was given
 * for the request (`timeFormats`, through `src/lib/i18n/request.ts` and the
 * providers). `useReaderTimes()` is for components, server or client;
 * async server code uses `getReaderTimes()` (`request-times.ts`), and emails
 * `formatDateTime` (`src/lib/format.ts`). See docs/i18n.md, "Formatting".
 */
import { useFormatter } from 'next-intl';

/** Shows times of day to the reader. */
export interface ReaderTimes {
  /**
   * A date and time, e.g. "Oct 23, 2026, 14:05" or "Oct 23, 2026, 2:05 PM". Pages leave the zone out,
   * since it's the reader's own.
   *
   * @param date - The moment.
   * @param options - How to show it.
   * @param options.zoneName - Names the zone, for a text that's copied and read elsewhere.
   */
  dateTime: (date: Date, options?: { zoneName?: boolean }) => string;
  /**
   * The time of a moment later today, e.g. "14:05" or "2:05 PM", where the date would
   * only add noise.
   *
   * @param date - The moment.
   */
  time: (date: Date) => string;
  /**
   * A clock time that belongs to no day or zone (business hours), e.g. "09:00" or "9:00 AM".
   *
   * @param minutes - Minutes after midnight.
   */
  clockTime: (minutes: number) => string;
}

/**
 * The reader's times, from next-intl's formatter for the request.
 *
 * @param format - The formatter (`useFormatter()` or `getFormatter()`).
 * @returns What shows times.
 */
export function readerTimes(format: ReturnType<typeof useFormatter>): ReaderTimes {
  return {
    /**
     * Shows a date and time, naming the zone only when it's asked for.
     *
     * @param date - The moment.
     * @param options - How to show it.
     * @param options.zoneName - Whether to name the zone.
     * @returns The text.
     */
    dateTime: (date, { zoneName = false } = {}) =>
      format.dateTime(date, zoneName ? 'dateTimeWithZone' : 'dateTime'),
    /**
     * Shows a time alone.
     *
     * @param date - The moment.
     * @returns The text.
     */
    time: (date) => format.dateTime(date, 'time'),
    /**
     * Shows a clock time. Any day does: both the moment and the text are in UTC.
     *
     * @param minutes - Minutes after midnight.
     * @returns The text.
     */
    clockTime: (minutes) =>
      format.dateTime(new Date(Date.UTC(2026, 0, 5, 0, minutes)), 'time', { timeZone: 'UTC' }),
  };
}

/**
 * Shows times to the reader of a component, server or client.
 *
 * @returns The reader's times.
 */
export default function useReaderTimes(): ReaderTimes {
  return readerTimes(useFormatter());
}
