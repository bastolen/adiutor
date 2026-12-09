/**
 * @file Tests for lengths of time in hours and minutes, and days of the
 * calendar.
 */
import { describe, expect, it } from 'vitest';

import { hoursAndMinutes, isCalendarDay, minutesFromFields, todayIn } from './calendar';

describe('hoursAndMinutes', () => {
  it('splits a time into whole hours and the minutes left', () => {
    expect(hoursAndMinutes(90)).toEqual({ hours: 1, minutes: 30 });
    expect(hoursAndMinutes(45)).toEqual({ hours: 0, minutes: 45 });
    expect(hoursAndMinutes(120)).toEqual({ hours: 2, minutes: 0 });
  });
});

describe('minutesFromFields', () => {
  it('adds up hours and minutes, with an empty field as nothing', () => {
    expect(minutesFromFields('1', '30', 24)).toBe(90);
    expect(minutesFromFields(' 2 ', '', 24)).toBe(120);
    expect(minutesFromFields('', '05', 24)).toBe(5);
    expect(minutesFromFields('24', '59', 24)).toBe(24 * 60 + 59);
  });

  it('takes as many digits of hours as the most hours has', () => {
    expect(minutesFromFields('1000', '', 9999)).toBe(60_000);
    expect(minutesFromFields('9999', '', 9999)).toBe(599_940);
    expect(minutesFromFields('10000', '', 9999)).toBeUndefined();
    expect(minutesFromFields('01000', '', 9999)).toBeUndefined();
    expect(minutesFromFields('999', '', 999)).toBe(59_940);
    expect(minutesFromFields('1000', '', 999)).toBeUndefined();
  });

  it('reads two empty fields as no time', () => {
    expect(minutesFromFields('', ' ', 24)).toBeNull();
  });

  it('refuses what is not a time, or longer than the field takes', () => {
    for (const [hours, minutes] of [
      ['0', '0'],
      ['25', ''],
      ['1', '60'],
      ['1.5', ''],
      ['-1', ''],
      ['1e1', ''],
      ['', '005'],
      ['0001', ''],
    ] as const) {
      expect(minutesFromFields(hours, minutes, 24)).toBeUndefined();
    }
  });
});

describe('isCalendarDay', () => {
  it('accepts a day that exists, as a date field sends it', () => {
    expect(isCalendarDay('2026-12-25')).toBe(true);
    expect(isCalendarDay('2028-02-29')).toBe(true);
  });

  it('refuses a day that does not exist, or another form', () => {
    for (const text of ['2026-04-31', '2027-02-29', '2026-13-01', '2026-1-5', '25-12-2026', '']) {
      expect(isCalendarDay(text)).toBe(false);
    }
  });
});

describe('todayIn', () => {
  it('is the day it is in the zone, which can differ from UTC', () => {
    const evening = new Date('2026-12-08T23:30:00Z');
    expect(todayIn('UTC', evening)).toBe('2026-12-08');
    expect(todayIn('Europe/Amsterdam', evening)).toBe('2026-12-09');
    expect(todayIn('America/New_York', evening)).toBe('2026-12-08');
  });
});
