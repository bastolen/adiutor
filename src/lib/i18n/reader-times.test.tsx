/**
 * @file Tests for the reader's times: each language's way of writing them, in
 * the reader's zone and time format, through the hook (components) and `getReaderTimes`
 * (async server code).
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { testLocale, testTimeFormat, testTimeZone } from '../../../tests/i18n/next-intl-mocks';
import renderInLocale from '../../../tests/i18n/render';
import type { Locale } from './locales';
import useReaderTimes from './reader-times';
import getReaderTimes from './request-times';
import type { DefaultTimeFormat } from './time-formats';

/** Five past two in the afternoon, in UTC. */
const AFTERNOON = new Date('2026-10-23T14:05:00Z');

/**
 * Shows {@link AFTERNOON} in each way, and nine o'clock as a clock time.
 */
function Times() {
  const times = useReaderTimes();
  return (
    <>
      <p data-testid="dateTime">{times.dateTime(AFTERNOON)}</p>
      <p data-testid="withZone">{times.dateTime(AFTERNOON, { zoneName: true })}</p>
      <p data-testid="time">{times.time(AFTERNOON)}</p>
      <p data-testid="clockTime">{times.clockTime(9 * 60)}</p>
    </>
  );
}

describe('useReaderTimes', () => {
  it.each<[Locale, DefaultTimeFormat, string, string, string, string]>([
    ['en-US', '24h', 'Oct 23, 2026, 14:05', 'Oct 23, 2026, 14:05 UTC', '14:05', '09:00'],
    ['en-US', '12h', 'Oct 23, 2026, 2:05 PM', 'Oct 23, 2026, 2:05 PM UTC', '2:05 PM', '9:00 AM'],
    ['en-US', 'auto', 'Oct 23, 2026, 2:05 PM', 'Oct 23, 2026, 2:05 PM UTC', '2:05 PM', '9:00 AM'],
    ['nl-NL', '24h', '23 okt 2026, 14:05', '23 okt 2026, 14:05 UTC', '14:05', '9:00'],
    ['nl-NL', 'auto', '23 okt 2026, 14:05', '23 okt 2026, 14:05 UTC', '14:05', '9:00'],
    ['es-ES', '24h', '23 oct 2026, 14:05', '23 oct 2026, 14:05 UTC', '14:05', '9:00'],
  ])(
    'writes times in %s with the time format %s',
    (locale, timeFormat, dateTime, withZone, time, clockTime) => {
      renderInLocale(locale, <Times />, 'UTC', timeFormat);

      expect(screen.getByTestId('dateTime').textContent).toBe(dateTime);
      expect(screen.getByTestId('withZone').textContent).toBe(withZone);
      expect(screen.getByTestId('time').textContent).toBe(time);
      expect(screen.getByTestId('clockTime').textContent).toBe(clockTime);
    },
  );

  it('shows a moment in the reader’s zone, and a clock time in none', () => {
    // Half an hour off the hour.
    renderInLocale('en-US', <Times />, 'Asia/Kolkata');

    expect(screen.getByTestId('dateTime').textContent).toBe('Oct 23, 2026, 19:35');
    expect(screen.getByTestId('time').textContent).toBe('19:35');
    expect(screen.getByTestId('clockTime').textContent).toBe('09:00');
  });
});

describe('getReaderTimes', () => {
  it('shows times in the request’s language, zone and time format', async () => {
    testLocale.current = 'en-US';
    testTimeZone.current = 'Europe/Amsterdam';

    expect((await getReaderTimes()).dateTime(AFTERNOON)).toBe('Oct 23, 2026, 16:05');

    testTimeFormat.current = '12h';
    const times = await getReaderTimes();
    expect(times.dateTime(AFTERNOON)).toBe('Oct 23, 2026, 4:05 PM');
    expect(times.time(AFTERNOON)).toBe('4:05 PM');
  });
});
