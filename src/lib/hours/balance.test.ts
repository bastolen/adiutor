/**
 * @file Unit tests for working out reserved hours: the bundle that ends first
 * first, expiry, time that goes over and the next bundle making it up, time
 * before the first bundle, bundles that start later, and the low limit.
 */
import { describe, expect, it } from 'vitest';

import {
  type BundleTerms,
  bundleState,
  bundleTakeOrder,
  type DayUsage,
  hoursBalance,
  hoursLevel,
} from './balance';

/**
 * A bundle of whole hours.
 *
 * @param id - Its ID.
 * @param hours - The hours reserved.
 * @param startsOn - Its first day.
 * @param endsOn - Its last day, if it ends.
 * @returns The bundle.
 */
const bundle = (
  id: string,
  hours: number,
  startsOn: string,
  endsOn: string | null = null,
): BundleTerms => ({ id, minutes: hours * 60, startsOn, endsOn });

/**
 * A day's counted time in whole hours.
 *
 * @param day - The day.
 * @param hours - The hours.
 * @returns The day's time.
 */
const worked = (day: string, hours: number): DayUsage => ({ day, minutes: hours * 60 });

describe('hoursBalance', () => {
  it('takes time off the bundle that ends first (the example in the plan)', () => {
    const first = bundle('a', 10, '2027-01-01', '2027-03-31');
    const second = bundle('b', 20, '2027-02-01');
    const balance = hoursBalance(
      [second, first],
      [worked('2027-01-10', 4), worked('2027-02-10', 8)],
      '2027-02-28',
    );
    expect(balance).toEqual({
      started: true,
      left: 18 * 60,
      upcoming: 0,
      used: 12 * 60,
      bundles: [
        { id: 'b', state: 'current', used: 2 * 60, left: 18 * 60, expired: 0 },
        { id: 'a', state: 'current', used: 10 * 60, left: 0, expired: 0 },
      ],
    });
  });

  it('lets what’s left of a bundle expire after its last day', () => {
    const first = bundle('a', 10, '2027-01-01', '2027-01-31');
    const balance = hoursBalance([first], [worked('2027-01-10', 4)], '2027-02-01');
    expect(balance.left).toBe(0);
    expect(balance.bundles[0]).toEqual({
      id: 'a',
      state: 'ended',
      used: 4 * 60,
      left: 0,
      expired: 6 * 60,
    });
    // On its last day it still counts.
    expect(hoursBalance([first], [worked('2027-01-10', 4)], '2027-01-31').left).toBe(6 * 60);
  });

  it('goes over when nothing is left, and the next bundle makes that up first', () => {
    const first = bundle('a', 2, '2027-01-01', '2027-01-31');
    const usage = [worked('2027-01-10', 3), worked('2027-02-10', 1)];
    const before = hoursBalance([first], usage, '2027-02-15');
    expect(before.left).toBe(-2 * 60);
    expect(before.bundles[0]).toMatchObject({ used: 2 * 60, left: 0, expired: 0 });

    const next = bundle('b', 10, '2027-03-01');
    const after = hoursBalance([first, next], usage, '2027-03-01');
    expect(after.left).toBe(8 * 60);
    expect(after.bundles[1]).toEqual({
      id: 'b',
      state: 'current',
      used: 2 * 60,
      left: 8 * 60,
      expired: 0,
    });
  });

  it('never takes off time worked before the first bundle starts', () => {
    const only = bundle('a', 10, '2027-02-01');
    const balance = hoursBalance(
      [only],
      [worked('2027-01-15', 5), worked('2027-02-01', 1)],
      '2027-02-10',
    );
    expect(balance).toMatchObject({ started: true, left: 9 * 60, used: 60 });
  });

  it('takes off the time since a backdated bundle’s first day', () => {
    const usage = [worked('2027-01-05', 2), worked('2027-01-20', 3)];
    expect(hoursBalance([bundle('a', 10, '2027-01-10')], usage, '2027-02-01').left).toBe(7 * 60);
    expect(hoursBalance([bundle('a', 10, '2027-01-01')], usage, '2027-02-01').left).toBe(5 * 60);
  });

  it('keeps a bundle that starts later out of the balance', () => {
    const now = bundle('a', 4, '2027-01-01');
    const later = bundle('b', 20, '2027-03-01');
    const balance = hoursBalance([now, later], [worked('2027-01-10', 6)], '2027-02-01');
    expect(balance).toMatchObject({ started: true, left: -2 * 60, upcoming: 20 * 60 });
    expect(balance.bundles[1]).toEqual({
      id: 'b',
      state: 'upcoming',
      used: 0,
      left: 0,
      expired: 0,
    });
  });

  it('has no balance before any bundle has started', () => {
    const balance = hoursBalance(
      [bundle('a', 10, '2027-03-01')],
      [worked('2027-01-10', 2)],
      '2027-02-01',
    );
    expect(balance).toMatchObject({ started: false, left: 0, used: 0, upcoming: 10 * 60 });
    expect(hoursBalance([], [worked('2027-01-10', 2)], '2027-02-01')).toEqual({
      started: false,
      left: 0,
      upcoming: 0,
      used: 0,
      bundles: [],
    });
  });

  it('takes a day’s time off a bundle that starts that day', () => {
    const balance = hoursBalance(
      [bundle('a', 1, '2027-01-01', '2027-01-10'), bundle('b', 5, '2027-01-10')],
      [worked('2027-01-10', 3)],
      '2027-01-10',
    );
    // The bundle that ends first goes first, the rest comes off the new one.
    expect(balance.bundles.map(({ used, left }) => ({ used, left }))).toEqual([
      { used: 60, left: 0 },
      { used: 2 * 60, left: 3 * 60 },
    ]);
  });

  it('leaves out time after the day and adds up a day that comes more than once', () => {
    const balance = hoursBalance(
      [bundle('a', 10, '2027-01-01')],
      [
        worked('2027-01-05', 1),
        worked('2027-01-05', 2),
        worked('2027-03-01', 4),
        { day: '2027-01-06', minutes: 0 },
      ],
      '2027-02-01',
    );
    expect(balance).toMatchObject({ left: 7 * 60, used: 3 * 60 });
  });

  it('has the same result whatever order the bundles and days come in', () => {
    const bundles = [
      bundle('c', 5, '2027-01-15', '2027-02-15'),
      bundle('a', 3, '2027-01-01', '2027-01-31'),
      bundle('b', 8, '2027-01-01'),
    ];
    const usage = [
      worked('2027-01-20', 4),
      worked('2027-01-02', 1),
      worked('2027-02-20', 2),
      worked('2027-02-01', 3),
    ];
    const once = hoursBalance(bundles, usage, '2027-03-01');
    const reversed = hoursBalance([...bundles].reverse(), [...usage].reverse(), '2027-03-01');
    expect(reversed.left).toBe(once.left);
    expect(new Map(reversed.bundles.map((use) => [use.id, use]))).toEqual(
      new Map(once.bundles.map((use) => [use.id, use])),
    );
  });
});

describe('bundleTakeOrder', () => {
  it('puts the bundle that ends first first, one without an end last, then the earliest', () => {
    const sorted = [
      bundle('d', 1, '2027-01-02'),
      bundle('c', 1, '2027-01-01'),
      bundle('b', 1, '2027-01-05', '2027-06-30'),
      bundle('a', 1, '2027-01-01', '2027-03-31'),
      bundle('e', 1, '2027-01-01'),
    ].sort(bundleTakeOrder);
    expect(sorted.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'e', 'd']);
  });
});

describe('bundleState', () => {
  it('says whether a bundle has started or ended on a day', () => {
    const only = bundle('a', 1, '2027-01-10', '2027-01-20');
    expect(bundleState(only, '2027-01-09')).toBe('upcoming');
    expect(bundleState(only, '2027-01-10')).toBe('current');
    expect(bundleState(only, '2027-01-20')).toBe('current');
    expect(bundleState(only, '2027-01-21')).toBe('ended');
  });
});

describe('hoursLevel', () => {
  const base = { upcoming: 0, used: 0, bundles: [] };
  it('compares what’s left with the low limit', () => {
    expect(hoursLevel({ ...base, started: false, left: 0 }, 120)).toBe('none');
    expect(hoursLevel({ ...base, started: true, left: -1 }, 120)).toBe('usedUp');
    expect(hoursLevel({ ...base, started: true, left: 0 }, 120)).toBe('usedUp');
    expect(hoursLevel({ ...base, started: true, left: 1 }, 120)).toBe('low');
    expect(hoursLevel({ ...base, started: true, left: 119 }, 120)).toBe('low');
    expect(hoursLevel({ ...base, started: true, left: 120 }, 120)).toBe('enough');
  });
});
