/**
 * @file Tests for the values of logged time: its roundings and limits.
 */
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_TIME_ROUNDING,
  isTimeRounding,
  roundUpMinutes,
  TIME_MAX_MINUTES,
  TIME_ROUNDINGS,
} from './values';

describe('isTimeRounding', () => {
  it('knows the roundings and nothing else', () => {
    expect(TIME_ROUNDINGS.every(isTimeRounding)).toBe(true);
    expect([0, 2, 60, '15', 15.5, undefined].some(isTimeRounding)).toBe(false);
  });

  it('starts at a minute, which rounds nothing', () => {
    expect(DEFAULT_TIME_ROUNDING).toBe(1);
    expect(roundUpMinutes(7, DEFAULT_TIME_ROUNDING)).toBe(7);
  });
});

describe('roundUpMinutes', () => {
  it('rounds up to the next step, and leaves a whole step alone', () => {
    expect(roundUpMinutes(7, 15)).toBe(15);
    expect(roundUpMinutes(15, 15)).toBe(15);
    expect(roundUpMinutes(16, 15)).toBe(30);
    expect(roundUpMinutes(1, 30)).toBe(30);
    expect(roundUpMinutes(61, 5)).toBe(65);
  });

  it('never goes past a day, whatever the rounding', () => {
    for (const rounding of TIME_ROUNDINGS) {
      expect(roundUpMinutes(TIME_MAX_MINUTES, rounding)).toBe(TIME_MAX_MINUTES);
      expect(roundUpMinutes(TIME_MAX_MINUTES - 1, rounding)).toBeLessThanOrEqual(TIME_MAX_MINUTES);
    }
  });
});
