/**
 * @file Tests for the rules of the emails about reserved hours: the switches a
 * form makes, when a fall to low or used up is news, and when a bundle is
 * about to expire.
 */
import { describe, expect, it } from 'vitest';

import type { HoursLevel } from './balance';
import { expiresSoon, hoursNoticeSwitches, type HoursSeen, levelNews } from './notices';

/**
 * What was seen of a company.
 *
 * @param level - How its balance stood.
 * @param countedMinutes - Its counted time in all.
 * @returns What was seen.
 */
const seen = (level: HoursLevel, countedMinutes: number): HoursSeen => ({ level, countedMinutes });

describe('hoursNoticeSwitches', () => {
  it('turns on the emails ticked and off the rest, ignoring anything else', () => {
    expect(hoursNoticeSwitches(['usedUp', 'added', 'everything', 'low '])).toEqual({
      low: false,
      usedUp: true,
      expiring: false,
      added: true,
    });
    expect(hoursNoticeSwitches([])).toEqual({
      low: false,
      usedUp: false,
      expiring: false,
      added: false,
    });
  });
});

describe('levelNews', () => {
  it('tells of a fall to low after enough, when more time was counted', () => {
    expect(levelNews(seen('enough', 600), seen('low', 660))).toBe('low');
  });

  it('tells of used up after enough or low, when more time was counted', () => {
    expect(levelNews(seen('enough', 600), seen('usedUp', 900))).toBe('usedUp');
    expect(levelNews(seen('low', 600), seen('usedUp', 615))).toBe('usedUp');
  });

  it('tells nothing the first time a company is seen', () => {
    expect(levelNews(null, seen('low', 60))).toBeNull();
    expect(levelNews(null, seen('usedUp', 600))).toBeNull();
  });

  it('tells nothing when no more time was counted: hours expired or a bundle changed', () => {
    expect(levelNews(seen('enough', 600), seen('low', 600))).toBeNull();
    expect(levelNews(seen('low', 600), seen('usedUp', 600))).toBeNull();
    // Less counted time: an entry was removed or stopped counting while a bundle shrank.
    expect(levelNews(seen('enough', 600), seen('usedUp', 540))).toBeNull();
  });

  it('tells nothing when a bundle starts low, or the level stays or rises', () => {
    expect(levelNews(seen('none', 0), seen('low', 30))).toBeNull();
    expect(levelNews(seen('none', 0), seen('usedUp', 30))).toBeNull();
    expect(levelNews(seen('low', 600), seen('low', 660))).toBeNull();
    expect(levelNews(seen('usedUp', 600), seen('usedUp', 660))).toBeNull();
    expect(levelNews(seen('usedUp', 600), seen('low', 660))).toBeNull();
    expect(levelNews(seen('low', 600), seen('enough', 660))).toBeNull();
  });

  it('tells of a fall again once hours were added in between', () => {
    const afterTopUp = seen('enough', 900);
    expect(levelNews(seen('usedUp', 900), afterTopUp)).toBeNull();
    expect(levelNews(afterTopUp, seen('low', 960))).toBe('low');
  });
});

describe('expiresSoon', () => {
  it('is true from 30 days before the last day up to that day', () => {
    expect(expiresSoon('2026-12-31', '2026-12-01')).toBe(true);
    expect(expiresSoon('2026-12-31', '2026-12-31')).toBe(true);
    expect(expiresSoon('2026-12-31', '2026-11-30')).toBe(false);
  });

  it('counts calendar days across months and leap days', () => {
    expect(expiresSoon('2028-03-01', '2028-01-31')).toBe(true);
    expect(expiresSoon('2028-03-02', '2028-01-31')).toBe(false);
  });

  it('is false once the last day has passed, and for a bundle without one', () => {
    expect(expiresSoon('2026-12-09', '2026-12-10')).toBe(false);
    expect(expiresSoon(null, '2026-12-10')).toBe(false);
  });
});
