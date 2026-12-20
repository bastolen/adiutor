/**
 * @file Tests for date and number formatting in each language and time zone.
 */
import { describe, expect, it } from 'vitest';

import formatDate, {
  formatCalendarDay,
  formatDateTime,
  formatDuration,
  formatFieldNumber,
  formatFileSize,
  formatList,
  formatMonth,
  formatRelative,
  formatShortMonth,
  formatWeekday,
  isSameDay,
  timeFormats,
} from './format';

const NOW = new Date('2026-10-23T12:00:00Z');

/**
 * A moment some seconds before {@link NOW}.
 *
 * @param seconds - How long before.
 * @returns The moment.
 */
const ago = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);

describe('formatDate', () => {
  it.each([
    ['en-US', 'Oct 23, 2026'],
    ['nl-NL', '23 okt 2026'],
    ['es-ES', '23 oct 2026'],
  ] as const)('formats the day in %s', (locale, expected) => {
    expect(formatDate(new Date('2026-10-23T23:30:00Z'), locale, 'UTC')).toBe(expected);
  });

  it.each([
    ['UTC', 'Oct 23, 2026'],
    ['America/New_York', 'Oct 23, 2026'],
    ['Europe/Amsterdam', 'Oct 24, 2026'],
    ['Asia/Kolkata', 'Oct 24, 2026'],
  ])('gives the day it is in %s', (timeZone, expected) => {
    expect(formatDate(new Date('2026-10-23T23:30:00Z'), 'en-US', timeZone)).toBe(expected);
  });
});

describe('timeFormats', () => {
  it.each([
    // Automatic: the language's own clock.
    ['auto', 'en-US', '2:05 PM', '12:05 AM', '12:00 PM'],
    ['auto', 'nl-NL', '14:05', '0:05', '12:00'],
    ['auto', 'es-ES', '14:05', '0:05', '12:00'],
    // Midnight is 00:05, never 24:05.
    ['24h', 'en-US', '14:05', '00:05', '12:00'],
    ['24h', 'nl-NL', '14:05', '0:05', '12:00'],
    ['24h', 'es-ES', '14:05', '0:05', '12:00'],
    ['12h', 'en-US', '2:05 PM', '12:05 AM', '12:00 PM'],
    ['12h', 'nl-NL', '2:05 p.m.', '12:05 a.m.', '12:00 p.m.'],
    ['12h', 'es-ES', '2:05 p. m.', '12:05 a. m.', '12:00 p. m.'],
  ] as const)(
    '%s in %s: the afternoon, midnight and noon',
    (timeFormat, locale, afternoon, midnight, noon) => {
      const format = new Intl.DateTimeFormat(locale, {
        ...timeFormats(timeFormat).time,
        timeZone: 'UTC',
      });
      const shown = ['14:05', '00:05', '12:00'].map((time) =>
        // Some languages put a no-break space inside "p. m." or before it.
        format.format(new Date(`2026-10-23T${time}:00Z`)).replaceAll(/[\u00A0\u202F]/g, ' '),
      );

      expect(shown).toEqual([afternoon, midnight, noon]);
    },
  );
});

describe('formatDateTime', () => {
  it.each([
    ['en-US', 'auto', 'Oct 23, 2026, 2:05 PM UTC'],
    ['en-US', '24h', 'Oct 23, 2026, 14:05 UTC'],
    ['en-US', '12h', 'Oct 23, 2026, 2:05 PM UTC'],
    ['nl-NL', 'auto', '23 okt 2026, 14:05 UTC'],
    ['nl-NL', '24h', '23 okt 2026, 14:05 UTC'],
    ['nl-NL', '12h', '23 okt 2026, 2:05 p.m. UTC'],
    ['es-ES', 'auto', '23 oct 2026, 14:05 UTC'],
    ['es-ES', '24h', '23 oct 2026, 14:05 UTC'],
    ['es-ES', '12h', '23 oct 2026, 2:05 p. m. UTC'],
  ] as const)('names the zone in %s, with the time format %s', (locale, timeFormat, expected) => {
    expect(
      formatDateTime(new Date('2026-10-23T14:05:00Z'), locale, 'UTC', timeFormat).replaceAll(
        /[\u00A0\u202F]/g,
        ' ',
      ),
    ).toBe(expected);
  });

  it('gives the time in the zone', () => {
    expect(
      formatDateTime(new Date('2026-01-15T14:05:00Z'), 'en-US', 'America/New_York', '24h'),
    ).toBe('Jan 15, 2026, 09:05 EST');
  });

  it('tells the two times of the hour that daylight saving repeats apart by their zone', () => {
    // Amsterdam's clocks go back from 3:00 to 2:00 on October 25, 2026.
    const summer = new Date('2026-10-25T00:30:00Z');
    const winter = new Date('2026-10-25T01:30:00Z');

    expect(formatDateTime(summer, 'nl-NL', 'Europe/Amsterdam', '24h')).toBe(
      '25 okt 2026, 02:30 CEST',
    );
    expect(formatDateTime(winter, 'nl-NL', 'Europe/Amsterdam', '24h')).toBe(
      '25 okt 2026, 02:30 CET',
    );
  });
});

describe('isSameDay', () => {
  const morning = new Date('2026-10-23T10:00:00Z');
  const lateEvening = new Date('2026-10-23T22:30:00Z');

  it('compares the days in the zone', () => {
    expect(isSameDay(morning, lateEvening, 'UTC')).toBe(true);
    // 00:30 on October 24 in Amsterdam.
    expect(isSameDay(morning, lateEvening, 'Europe/Amsterdam')).toBe(false);
  });
});

describe('formatRelative', () => {
  it.each([
    [10, 'just now'],
    [5 * 60, '5 minutes ago'],
    [3 * 60 * 60, '3 hours ago'],
    [24 * 60 * 60, 'yesterday'],
    [4 * 24 * 60 * 60, '4 days ago'],
    [30 * 24 * 60 * 60, 'Sep 23, 2026'],
  ])('describes %i seconds ago as "%s"', (seconds, expected) => {
    expect(formatRelative(ago(seconds), 'en-US', 'UTC', { justNow: 'just now', now: NOW })).toBe(
      expected,
    );
  });

  it.each([
    ['nl-NL', '5 minuten geleden', 'gisteren'],
    ['es-ES', 'hace 5 minutos', 'ayer'],
  ] as const)('speaks %s', (locale, minutes, yesterday) => {
    expect(formatRelative(ago(5 * 60), locale, 'UTC', { justNow: '', now: NOW })).toBe(minutes);
    expect(formatRelative(ago(24 * 60 * 60), locale, 'UTC', { justNow: '', now: NOW })).toBe(
      yesterday,
    );
  });

  it("gives the reader's day after a week", () => {
    const lateEvening = new Date('2026-09-23T23:30:00Z');

    expect(formatRelative(lateEvening, 'en-US', 'UTC', { justNow: '', now: NOW })).toBe(
      'Sep 23, 2026',
    );
    expect(formatRelative(lateEvening, 'en-US', 'Asia/Kolkata', { justNow: '', now: NOW })).toBe(
      'Sep 24, 2026',
    );
  });

  it('treats future times as now', () => {
    expect(formatRelative(ago(-30), 'en-US', 'UTC', { justNow: 'just now', now: NOW })).toBe(
      'just now',
    );
  });
});

describe('formatDuration', () => {
  /** A minute in milliseconds. */
  const MINUTE = 60_000;

  it.each([
    [0, '1 minute'],
    [20_000, '1 minute'],
    [45 * MINUTE, '45 minutes'],
    [59 * MINUTE, '59 minutes'],
    [60 * MINUTE, '1 hour'],
    [150 * MINUTE, '3 hours'],
    [47 * 60 * MINUTE, '47 hours'],
    [48 * 60 * MINUTE, '2 days'],
    [10 * 24 * 60 * MINUTE, '10 days'],
  ])('says %i milliseconds as %s', (milliseconds, expected) => {
    expect(formatDuration(milliseconds, 'en-US')).toBe(expected);
  });

  it.each([
    ['nl-NL', '45 minuten', '2 uur', '3 dagen'],
    ['es-ES', '45 minutos', '2 horas', '3 días'],
  ] as const)('speaks %s', (locale, minutes, hours, days) => {
    expect(formatDuration(45 * MINUTE, locale)).toBe(minutes);
    expect(formatDuration(120 * MINUTE, locale)).toBe(hours);
    expect(formatDuration(3 * 24 * 60 * MINUTE, locale)).toBe(days);
  });
});

describe('formatFieldNumber', () => {
  it('writes a field’s number as the reader’s language does', () => {
    expect(formatFieldNumber('1234.5', 'en-US')).toBe('1,234.5');
    expect(formatFieldNumber('1234.5', 'nl-NL')).toBe('1.234,5');
    expect(formatFieldNumber('-0.0001', 'es-ES')).toBe('-0,0001');
  });

  it('keeps every digit of the largest number a field takes', () => {
    expect(formatFieldNumber('999999999999999.9999', 'en-US')).toBe('999,999,999,999,999.9999');
  });
});

describe('formatList', () => {
  it.each([
    ['en-US', 'Sam Support, Morgan Manager, and Robin Admin'],
    ['nl-NL', 'Sam Support, Morgan Manager en Robin Admin'],
    ['es-ES', 'Sam Support, Morgan Manager y Robin Admin'],
  ] as const)('joins names the way %s does', (locale, expected) => {
    expect(formatList(['Sam Support', 'Morgan Manager', 'Robin Admin'], locale)).toBe(expected);
  });

  it('gives one name as it is', () => {
    expect(formatList(['Sam Support'], 'en-US')).toBe('Sam Support');
  });
});

describe('formatFileSize', () => {
  it('uses the largest unit the size fills, with one decimal below 10', () => {
    expect(formatFileSize(512, 'en-US')).toBe('512 bytes');
    expect(formatFileSize(240_000, 'en-US')).toBe('240 kB');
    expect(formatFileSize(1_234_567, 'en-US')).toBe('1.2 MB');
    expect(formatFileSize(25_000_000, 'en-US')).toBe('25 MB');
  });

  it('writes the size the reader’s way', () => {
    expect(formatFileSize(1_234_567, 'nl-NL')).toBe('1,2 MB');
    expect(formatFileSize(1_234_567, 'es-ES')).toBe('1,2 MB');
  });

  it('writes bytes out, in the plural where the language has one', () => {
    expect(formatFileSize(1, 'en-US')).toBe('1 byte');
    expect(formatFileSize(14, 'nl-NL')).toBe('14 byte');
    expect(formatFileSize(14, 'es-ES')).toBe('14 bytes');
  });
});

describe('formatCalendarDay', () => {
  it('formats a day of the calendar with its weekday, whatever the zone', () => {
    expect(formatCalendarDay('2026-12-25', 'en-US')).toBe('Fri, Dec 25, 2026');
    expect(formatCalendarDay('2026-12-25', 'nl-NL')).toBe('vr 25 dec 2026');
  });
});

describe('formatMonth and formatShortMonth', () => {
  it('name a month that belongs to no zone in full and in short, in the reader’s language', () => {
    expect(formatMonth('2026-03', 'en-US')).toBe('March 2026');
    expect(formatShortMonth('2026-03', 'en-US')).toBe('Mar');
    expect(formatShortMonth('2026-03', 'nl-NL')).toBe('mrt');
    expect(formatShortMonth('2026-03', 'es-ES')).toBe('mar');
  });
});

describe('formatWeekday', () => {
  it('names the days from Monday (1) to Sunday (7)', () => {
    expect(formatWeekday(1, 'en-US')).toBe('Monday');
    expect(formatWeekday(7, 'en-US')).toBe('Sunday');
    expect(formatWeekday(3, 'es-ES', 'short')).toBe('mié');
  });
});
