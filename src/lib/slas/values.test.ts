/**
 * @file Tests for the values of SLAs: the countings, the business hours'
 * rules, clock times, hours and minutes, and calendar days.
 */
import { describe, expect, it } from 'vitest';

import {
  businessHoursProblem,
  clockTime,
  DEFAULT_BUSINESS_HOURS,
  hoursAndMinutes,
  isCalendarDay,
  isSlaCounting,
  isWeekday,
  minutesOfClockTime,
  SLA_MAX_MINUTES,
} from './values';

describe('isSlaCounting', () => {
  it('knows the three ways of counting and nothing else', () => {
    expect(isSlaCounting('all_days')).toBe(true);
    expect(isSlaCounting('working_days')).toBe(true);
    expect(isSlaCounting('business_hours')).toBe(true);
    expect(isSlaCounting('weekdays')).toBe(false);
    expect(isSlaCounting(undefined)).toBe(false);
  });
});

describe('isWeekday', () => {
  it('numbers the days from Monday (1) to Sunday (7)', () => {
    expect([1, 7].every(isWeekday)).toBe(true);
    expect([0, 8, '1', 1.5].some(isWeekday)).toBe(false);
  });
});

describe('the longest time', () => {
  it('is 999 hours and 59 minutes', () => {
    expect(hoursAndMinutes(SLA_MAX_MINUTES)).toEqual({ hours: 999, minutes: 59 });
  });
});

describe('businessHoursProblem', () => {
  it('accepts the default hours', () => {
    expect(businessHoursProblem(DEFAULT_BUSINESS_HOURS)).toBeNull();
  });

  it('refuses a closing time that is not after the opening time', () => {
    expect(businessHoursProblem({ ...DEFAULT_BUSINESS_HOURS, closesAt: 540 })).toBe(
      'closes_before_opens',
    );
    expect(businessHoursProblem({ ...DEFAULT_BUSINESS_HOURS, closesAt: 480 })).toBe(
      'closes_before_opens',
    );
  });

  it('refuses hours without a working day', () => {
    expect(businessHoursProblem({ ...DEFAULT_BUSINESS_HOURS, workingDays: [] })).toBe(
      'no_working_days',
    );
  });
});

describe('clock times', () => {
  it('reads a time on a 24-hour clock', () => {
    expect(minutesOfClockTime('09:30')).toBe(570);
    expect(minutesOfClockTime(' 00:00 ')).toBe(0);
    expect(minutesOfClockTime('23:59')).toBe(1439);
  });

  it('refuses anything else', () => {
    for (const text of ['24:00', '9:30', '09:60', '09:30:00', '', 'noon']) {
      expect(minutesOfClockTime(text)).toBeNull();
    }
  });

  it('writes minutes after midnight as a time field shows them', () => {
    expect(clockTime(570)).toBe('09:30');
    expect(clockTime(0)).toBe('00:00');
    expect(clockTime(1439)).toBe('23:59');
  });
});

describe('hoursAndMinutes', () => {
  it('splits a time into whole hours and the minutes left', () => {
    expect(hoursAndMinutes(90)).toEqual({ hours: 1, minutes: 30 });
    expect(hoursAndMinutes(45)).toEqual({ hours: 0, minutes: 45 });
    expect(hoursAndMinutes(120)).toEqual({ hours: 2, minutes: 0 });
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
