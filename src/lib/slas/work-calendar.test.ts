/**
 * @file Tests for counting SLA time: local moments across daylight saving
 * time (Amsterdam, New York, Lord Howe's half hour, Kathmandu's quarter),
 * each way of counting, weekends, closed days, times before opening, and a
 * calendar that never counts.
 */
import { describe, expect, it } from 'vitest';

import { DEFAULT_BUSINESS_HOURS } from './values';
import {
  afterCounted,
  countedBetween,
  localDate,
  momentOf,
  type WorkCalendar,
} from './work-calendar';

/** One hour in milliseconds. */
const HOUR = 60 * 60_000;

/** Amsterdam, 09:00 to 17:00 on weekdays, Christmas Day closed. */
const AMSTERDAM: WorkCalendar = {
  timeZone: 'Europe/Amsterdam',
  hours: DEFAULT_BUSINESS_HOURS,
  closedDays: new Set(['2026-12-25']),
};

/**
 * A moment in UTC.
 *
 * @param text - The moment, e.g. `2026-12-04T15:00`.
 * @returns It in milliseconds.
 */
const utc = (text: string) => Date.parse(`${text}:00Z`);

describe('momentOf', () => {
  it('finds a local time in winter and in summer', () => {
    /**
     * A day in 2026.
     *
     * @param month - The month, from 1.
     * @param day - The day of the month.
     * @returns The date.
     */
    const at = (month: number, day: number) => ({ year: 2026, month, day });
    expect(momentOf('Europe/Amsterdam', at(12, 1), 9 * 60)).toBe(utc('2026-12-01T08:00'));
    expect(momentOf('Europe/Amsterdam', at(7, 1), 9 * 60)).toBe(utc('2026-07-01T07:00'));
    expect(momentOf('Asia/Kathmandu', at(1, 5), 9 * 60)).toBe(utc('2026-01-05T03:15'));
    expect(momentOf('America/New_York', at(3, 9), 9 * 60)).toBe(utc('2026-03-09T13:00'));
  });

  it('moves a time the clocks skip forward by the gap, and takes the earlier of a repeated one', () => {
    // 02:30 doesn't exist on 29 March in Amsterdam: it becomes 03:30.
    expect(momentOf('Europe/Amsterdam', { year: 2026, month: 3, day: 29 }, 150)).toBe(
      utc('2026-03-29T01:30'),
    );
    // 02:30 happens twice on 25 October: the first one, still in summer time.
    expect(momentOf('Europe/Amsterdam', { year: 2026, month: 10, day: 25 }, 150)).toBe(
      utc('2026-10-25T00:30'),
    );
    // Lord Howe's clocks skip half an hour, from 02:00 to 02:30.
    expect(momentOf('Australia/Lord_Howe', { year: 2026, month: 10, day: 4 }, 135)).toBe(
      utc('2026-10-03T15:45'),
    );
  });

  it('gives the next midnight for 24:00', () => {
    expect(momentOf('UTC', { year: 2026, month: 12, day: 31 }, 24 * 60)).toBe(
      utc('2027-01-01T00:00'),
    );
  });
});

describe('localDate', () => {
  it('is the date where the zone is, not in UTC', () => {
    expect(localDate('Europe/Amsterdam', utc('2026-12-31T23:30'))).toEqual({
      year: 2027,
      month: 1,
      day: 1,
    });
  });
});

describe('countedBetween', () => {
  it('counts every hour on all days', () => {
    expect(
      countedBetween(AMSTERDAM, 'all_days', utc('2026-12-04T15:00'), utc('2026-12-07T09:00')),
    ).toBe(66 * HOUR);
  });

  it('counts only business hours, over a weekend', () => {
    // Friday 16:00 to Monday 10:00 in Amsterdam: an hour on Friday and an hour on Monday.
    expect(
      countedBetween(AMSTERDAM, 'business_hours', utc('2026-12-04T15:00'), utc('2026-12-07T09:00')),
    ).toBe(2 * HOUR);
  });

  it('counts working days whole, over a weekend', () => {
    // Friday 22:00 to Monday 02:00: two hours on each working day.
    expect(
      countedBetween(AMSTERDAM, 'working_days', utc('2026-12-04T21:00'), utc('2026-12-07T01:00')),
    ).toBe(4 * HOUR);
  });

  it('counts a working day as long as daylight saving time makes it', () => {
    const sundays: WorkCalendar = {
      ...AMSTERDAM,
      hours: { ...DEFAULT_BUSINESS_HOURS, workingDays: [7] },
    };
    // Sunday 29 March 2026 has 23 hours in Amsterdam.
    expect(
      countedBetween(sundays, 'working_days', utc('2026-03-28T11:00'), utc('2026-03-30T10:00')),
    ).toBe(23 * HOUR);
  });

  it('counts nothing backwards', () => {
    expect(
      countedBetween(AMSTERDAM, 'all_days', utc('2026-12-04T15:00'), utc('2026-12-04T14:00')),
    ).toBe(0);
  });
});

describe('afterCounted', () => {
  it('skips the weekend and a closed day', () => {
    // Thursday 24 December 16:00 plus two business hours: one on Thursday, then Monday 10:00.
    expect(afterCounted(AMSTERDAM, 'business_hours', utc('2026-12-24T15:00'), 2 * HOUR)).toBe(
      utc('2026-12-28T09:00'),
    );
  });

  it('starts at opening time for a request raised before it, or on a weekend', () => {
    expect(afterCounted(AMSTERDAM, 'business_hours', utc('2026-12-07T06:00'), HOUR)).toBe(
      utc('2026-12-07T09:00'),
    );
    expect(afterCounted(AMSTERDAM, 'business_hours', utc('2026-12-05T12:00'), 0)).toBe(
      utc('2026-12-07T08:00'),
    );
  });

  it('adds every hour on all days, closed days too', () => {
    expect(afterCounted(AMSTERDAM, 'all_days', utc('2026-12-24T15:00'), 30 * HOUR)).toBe(
      utc('2026-12-25T21:00'),
    );
  });

  it('gives nothing when the calendar never counts that much', () => {
    const mondays = new Set<string>();
    for (let day = Date.UTC(2026, 11, 7); day < Date.UTC(2032, 0, 1); day += 7 * 24 * HOUR) {
      mondays.add(new Date(day).toISOString().slice(0, 10));
    }
    const never: WorkCalendar = {
      timeZone: 'UTC',
      hours: { ...DEFAULT_BUSINESS_HOURS, workingDays: [1] },
      closedDays: mondays,
    };
    expect(afterCounted(never, 'business_hours', utc('2026-12-06T12:00'), HOUR)).toBeNull();
  });
});
