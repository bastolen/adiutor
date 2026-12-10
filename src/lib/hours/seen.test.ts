/** @file Tests for what a company sees of its time: its first day and the entries a day shows. */
import { describe, expect, it } from 'vitest';

import { entriesNewlySeen, firstHoursDay } from './seen';

describe('firstHoursDay', () => {
  it('is the earliest first day of the bundles', () => {
    expect(firstHoursDay(['2026-03-01', '2026-01-15', '2026-02-01'])).toBe('2026-01-15');
  });

  it('is none without a bundle', () => {
    expect(firstHoursDay([])).toBeNull();
  });
});

describe('entriesNewlySeen', () => {
  const days = [
    { day: '2026-01-10', entries: 2 },
    { day: '2026-01-20', entries: 3 },
    { day: '2026-02-01', entries: 1 },
  ];

  it('counts every entry from a day on when the company sees none yet', () => {
    expect(entriesNewlySeen(days, '2026-01-15', null)).toBe(4);
    expect(entriesNewlySeen(days, '2026-01-10', null)).toBe(6);
  });

  it('counts only the entries before the first day it sees so far', () => {
    expect(entriesNewlySeen(days, '2026-01-01', '2026-01-20')).toBe(2);
    expect(entriesNewlySeen(days, '2026-01-15', '2026-02-01')).toBe(3);
  });

  it('counts none when the day is no earlier than the first day so far', () => {
    expect(entriesNewlySeen(days, '2026-01-20', '2026-01-20')).toBe(0);
    expect(entriesNewlySeen(days, '2026-03-01', '2026-01-20')).toBe(0);
  });

  it('counts none after the last entry', () => {
    expect(entriesNewlySeen(days, '2026-02-02', null)).toBe(0);
  });
});
