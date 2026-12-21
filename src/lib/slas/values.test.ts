/**
 * @file Tests for the values of SLAs: the countings, the business hours'
 * rules and clock times.
 */
import { describe, expect, it } from 'vitest';

import { hoursAndMinutes } from '../calendar';
import {
  businessHoursProblem,
  clockTime,
  DEFAULT_BUSINESS_HOURS,
  isSlaCounting,
  isWeekday,
  minutesOfClockTime,
  minutesOfTypedTime,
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

  it.each([
    ['9', 540],
    ['9:30', 570],
    ['09:30', 570],
    ['9.30', 570],
    ['930', 570],
    ['0930', 570],
    ['9u30', 570],
    ['9h30', 570],
    ['9 uur', 540],
    ['21:30', 1290],
    ['2130', 1290],
    ['9am', 540],
    [' 9:30 AM ', 570],
    ['9:30\u202fPM', 1290],
    ['9:30 p.m.', 1290],
    ['9:30\u00a0p.\u00a0m.', 1290],
    ['12 am', 0],
    ['12:05 a.m.', 5],
    ['12 pm', 720],
    ['0', 0],
    ['00:00', 0],
    ['23:59', 1439],
  ])('reads %j as someone typed it', (text, minutes) => {
    expect(minutesOfTypedTime(text)).toBe(minutes);
  });

  it.each([
    '',
    ' ',
    '24:00',
    '24',
    '9:60',
    '960',
    '9:5',
    '9:',
    '13 pm',
    '0 am',
    '-9',
    '9:30:00',
    '12345',
    'noon',
    '9 xm',
    `9${' '.repeat(20)}`,
  ])('refuses %j', (text) => {
    expect(minutesOfTypedTime(text)).toBeNull();
  });

  it('writes minutes after midnight as a time field shows them', () => {
    expect(clockTime(570)).toBe('09:30');
    expect(clockTime(0)).toBe('00:00');
    expect(clockTime(1439)).toBe('23:59');
  });
});
