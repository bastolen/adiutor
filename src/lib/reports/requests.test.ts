/**
 * @file Tests for how the Requests report's counts add up: the requests open
 * at each month's end, and the totals of a period.
 */
import { describe, expect, it } from 'vitest';

import {
  addRequestCounts,
  countsNothing,
  emptyRequestCounts,
  monthTotals,
  openChange,
  periodTotals,
  type RequestCounts,
} from './requests';

/**
 * Counts with some of them given.
 *
 * @param given - The counts that aren't zero.
 * @returns The counts.
 */
const counts = (given: Partial<RequestCounts>): RequestCounts => ({
  ...emptyRequestCounts(),
  ...given,
});

/** Three months, oldest first, with a month without anything in the middle. */
const MONTHS = ['2026-10', '2026-11', '2026-12'];

/** Each month's counts. */
const COUNTS = new Map([
  ['2026-10', counts({ raised: 5, solved: 2, cancelled: 1 })],
  ['2026-12', counts({ raised: 3, solved: 4, reopened: 2 })],
]);

describe('openChange', () => {
  it('adds the raised and reopened requests and takes off the solved and cancelled ones', () => {
    expect(openChange(counts({ raised: 4, reopened: 1, solved: 2, cancelled: 1 }))).toBe(2);
  });
});

describe('monthTotals', () => {
  it('carries the requests open at each month’s end into the next, oldest first', () => {
    expect(monthTotals(10, MONTHS, COUNTS)).toEqual([
      { month: '2026-10', raised: 5, solved: 2, cancelled: 1, reopened: 0, openAtEnd: 12 },
      { month: '2026-11', raised: 0, solved: 0, cancelled: 0, reopened: 0, openAtEnd: 12 },
      { month: '2026-12', raised: 3, solved: 4, cancelled: 0, reopened: 2, openAtEnd: 13 },
    ]);
  });

  it('holds open at the end = open before + raised + reopened − solved − cancelled', () => {
    let before = 7;
    monthTotals(before, MONTHS, COUNTS).forEach((row) => {
      expect(row.openAtEnd).toBe(before + row.raised + row.reopened - row.solved - row.cancelled);
      before = row.openAtEnd;
    });
  });

  it('counts nothing in a month without counts', () => {
    expect(monthTotals(0, ['2026-01'], new Map())).toEqual([
      { month: '2026-01', raised: 0, solved: 0, cancelled: 0, reopened: 0, openAtEnd: 0 },
    ]);
  });
});

describe('periodTotals', () => {
  it('adds up every month, with the requests open at the last one’s end', () => {
    expect(periodTotals(10, MONTHS, COUNTS, null)).toEqual({
      raised: 8,
      solved: 6,
      cancelled: 1,
      reopened: 2,
      openAtEnd: 13,
    });
  });

  it('counts one month, with the requests open at its end', () => {
    expect(periodTotals(10, MONTHS, COUNTS, '2026-11')).toEqual({
      raised: 0,
      solved: 0,
      cancelled: 0,
      reopened: 0,
      openAtEnd: 12,
    });
    expect(periodTotals(10, MONTHS, COUNTS, '2026-10').openAtEnd).toBe(12);
  });
});

describe('addRequestCounts', () => {
  it('adds counts into others', () => {
    const into = counts({ raised: 1, reopened: 1 });
    expect(addRequestCounts(into, counts({ raised: 2, solved: 1, cancelled: 3 }))).toBe(into);
    expect(into).toEqual({ raised: 3, solved: 1, cancelled: 3, reopened: 1 });
  });
});

describe('countsNothing', () => {
  it('says whether every count is zero', () => {
    expect(countsNothing(emptyRequestCounts())).toBe(true);
    expect(countsNothing(counts({ reopened: 1 }))).toBe(false);
  });
});
