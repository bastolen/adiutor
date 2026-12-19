/**
 * @file Tests for the reader's times: each language's way of writing them, in
 * the reader's zone, through the hook (components) and `getReaderTimes`
 * (async server code).
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { testLocale, testTimeZone } from '../../../tests/i18n/next-intl-mocks';
import renderInLocale from '../../../tests/i18n/render';
import type { Locale } from './locales';
import useReaderTimes from './reader-times';
import getReaderTimes from './request-times';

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
  it.each<[Locale, string, string, string, string]>([
    ['en-US', 'Oct 23, 2026, 2:05 PM', 'Oct 23, 2026, 2:05 PM UTC', '2:05 PM', '9:00 AM'],
    ['nl-NL', '23 okt 2026, 14:05', '23 okt 2026, 14:05 UTC', '14:05', '9:00'],
    ['es-ES', '23 oct 2026, 14:05', '23 oct 2026, 14:05 UTC', '14:05', '9:00'],
  ])('writes times as %s does', (locale, dateTime, withZone, time, clockTime) => {
    renderInLocale(locale, <Times />);

    expect(screen.getByTestId('dateTime').textContent).toBe(dateTime);
    expect(screen.getByTestId('withZone').textContent).toBe(withZone);
    expect(screen.getByTestId('time').textContent).toBe(time);
    expect(screen.getByTestId('clockTime').textContent).toBe(clockTime);
  });

  it('shows a moment in the reader’s zone, and a clock time in none', () => {
    // Half an hour off the hour.
    renderInLocale('en-US', <Times />, 'Asia/Kolkata');

    expect(screen.getByTestId('dateTime').textContent).toBe('Oct 23, 2026, 7:35 PM');
    expect(screen.getByTestId('time').textContent).toBe('7:35 PM');
    expect(screen.getByTestId('clockTime').textContent).toBe('9:00 AM');
  });
});

describe('getReaderTimes', () => {
  it('shows times in the request’s language and zone', async () => {
    testLocale.current = 'nl-NL';
    testTimeZone.current = 'Europe/Amsterdam';

    const times = await getReaderTimes();

    expect(times.dateTime(AFTERNOON)).toBe('23 okt 2026, 16:05');
    expect(times.time(AFTERNOON)).toBe('16:05');
  });
});
