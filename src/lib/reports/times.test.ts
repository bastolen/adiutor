/** @file Tests for the Requests report's response and solution times. */
import { describe, expect, it } from 'vitest';

import { NO_TIMES, timesAnything, wholeMinutes } from './times';

describe('timesAnything', () => {
  it('is false without a first response and a solution', () => {
    expect(timesAnything(NO_TIMES)).toBe(false);
  });

  it('is true with either', () => {
    expect(timesAnything({ firstResponse: 0, solution: null })).toBe(true);
    expect(timesAnything({ firstResponse: null, solution: 90 })).toBe(true);
  });
});

describe('wholeMinutes', () => {
  it('rounds a median to the nearest minute', () => {
    expect(wholeMinutes(89.5)).toBe(90);
    expect(wholeMinutes(89.49)).toBe(89);
  });

  it('reads a median the database gives as text', () => {
    expect(wholeMinutes('125.25')).toBe(125);
  });

  it('reads none as none', () => {
    expect(wholeMinutes(null)).toBeNull();
    expect(wholeMinutes(undefined)).toBeNull();
  });

  it('never gives less than nothing, nor something that is not a number', () => {
    expect(wholeMinutes(-3)).toBe(0);
    expect(wholeMinutes('soon')).toBeNull();
  });
});
