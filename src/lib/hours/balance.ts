/**
 * @file A company's reserved hours worked out from its bundles and its counted
 * time (decision 0068), never stored: a correction, backdated time or a
 * backdated bundle needs no repair. Counted time is taken off the bundle
 * that ends first; what's left of a bundle after its last day expires; time
 * used when nothing is left goes over, and the next bundle makes that up
 * first; time worked before the first bundle starts is never taken off.
 * Pure, so the bundle dialog works out what the balance becomes as it's
 * filled in, with the same rules as the server.
 */

/** A bundle of reserved hours, as the balance needs it. */
export interface BundleTerms {
  /** Its ID, which also orders bundles that are alike. */
  id: string;
  /** The time reserved, in minutes. */
  minutes: number;
  /** Its first day, `YYYY-MM-DD`. */
  startsOn: string;
  /** Its last day, `YYYY-MM-DD`, or `null` when it doesn't end. */
  endsOn: string | null;
}

/** The counted time of one day, in minutes (rounded, as it's logged). */
export interface DayUsage {
  /** The day, `YYYY-MM-DD`. */
  day: string;
  /** The counted minutes worked that day. */
  minutes: number;
}

/** Where a bundle is on a day: not started, running, or past its last day. */
export type BundleState = 'upcoming' | 'current' | 'ended';

/** What became of one bundle by a day. */
export interface BundleUse {
  /** The bundle's ID. */
  id: string;
  /** Where it is. */
  state: BundleState;
  /** The minutes of it that counted time used, time that went over before it included. */
  used: number;
  /** The minutes left of it: none once it has ended. */
  left: number;
  /** The minutes that were left when it ended, which expired. */
  expired: number;
}

/** A company's reserved hours on a day. */
export interface HoursBalance {
  /** Whether a bundle has started by the day: before that there's no balance. */
  started: boolean;
  /** The minutes left, below zero when more counted time was used than is left. */
  left: number;
  /** The minutes of bundles that start after the day. */
  upcoming: number;
  /** The counted minutes worked since the first bundle started. */
  used: number;
  /** What became of each bundle, in the order they were given. */
  bundles: BundleUse[];
}

/**
 * How a balance stands against the low limit: no balance yet, used up, low,
 * or enough (see {@link hoursLevel}).
 */
export const HOURS_LEVELS = ['none', 'usedUp', 'low', 'enough'] as const;

/** How a balance stands against the low limit (see {@link HOURS_LEVELS}). */
export type HoursLevel = (typeof HOURS_LEVELS)[number];

/** A bundle as the walk keeps it. */
interface Running {
  /** The bundle. */
  terms: BundleTerms;
  /** Whether its first day has come. */
  started: boolean;
  /** Whether its last day has passed. */
  ended: boolean;
  /** Its minutes used so far. */
  used: number;
  /** Its minutes left so far. */
  left: number;
  /** Its minutes that expired. */
  expired: number;
}

/** A step of the walk: a bundle starting, a day's time, or a bundle's last day ending. */
type Step =
  | { day: string; phase: 0; bundle: BundleTerms }
  | { day: string; phase: 1; minutes: number }
  | { day: string; phase: 2; bundle: BundleTerms };

/**
 * Which of two bundles counted time is taken off first: the one that ends
 * first (one without an end last), then the one that started first, then by
 * ID, so the order never depends on how they were listed.
 *
 * @param a - A bundle.
 * @param b - Another bundle.
 * @returns Below zero when `a` comes first.
 */
export function bundleTakeOrder(a: BundleTerms, b: BundleTerms): number {
  if (a.endsOn !== b.endsOn) {
    if (a.endsOn === null) {
      return 1;
    }
    if (b.endsOn === null) {
      return -1;
    }
    return a.endsOn < b.endsOn ? -1 : 1;
  }
  if (a.startsOn !== b.startsOn) {
    return a.startsOn < b.startsOn ? -1 : 1;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

/**
 * Orders two steps: by day, and on one day the bundles that start before
 * the day's time and the bundles that end after it (in the order time is
 * taken off them).
 *
 * @param a - A step.
 * @param b - Another step.
 * @returns Below zero when `a` comes first.
 */
function stepOrder(a: Step, b: Step): number {
  if (a.day !== b.day) {
    return a.day < b.day ? -1 : 1;
  }
  if (a.phase !== b.phase) {
    return a.phase - b.phase;
  }
  return a.phase === 1 || b.phase === 1 ? 0 : bundleTakeOrder(a.bundle, b.bundle);
}

/**
 * Where a bundle is on a day.
 *
 * @param bundle - The bundle.
 * @param today - The day, `YYYY-MM-DD`.
 * @returns Its state.
 */
export function bundleState(bundle: BundleTerms, today: string): BundleState {
  if (bundle.startsOn > today) {
    return 'upcoming';
  }
  return bundle.endsOn !== null && bundle.endsOn < today ? 'ended' : 'current';
}

/**
 * Works out a company's reserved hours on a day from its bundles (the removed
 * ones left out) and its counted time per day. Each bundle that starts first
 * makes up time that went over; each day's time is taken off the bundles
 * running that day, the one that ends first first, and what none of them has
 * left goes over; a bundle's minutes left after its last day expire. Time
 * after the day, and time before the first bundle started, is left out.
 *
 * @param bundles - The company's bundles, in any order.
 * @param usage - Its counted time per day, in any order (a day may come more than once).
 * @param today - The day to work it out for, `YYYY-MM-DD` in Adiutor's default time zone.
 * @returns The balance.
 */
export function hoursBalance(
  bundles: readonly BundleTerms[],
  usage: readonly DayUsage[],
  today: string,
): HoursBalance {
  const running = new Map<string, Running>(
    bundles.map((terms) => [
      terms.id,
      { terms, started: false, ended: false, used: 0, left: 0, expired: 0 },
    ]),
  );
  const steps: Step[] = [
    ...bundles
      .filter(({ startsOn }) => startsOn <= today)
      .map((bundle): Step => ({ day: bundle.startsOn, phase: 0, bundle })),
    ...usage
      .filter(({ day, minutes }) => day <= today && minutes > 0)
      .map(({ day, minutes }): Step => ({ day, phase: 1, minutes })),
    ...bundles
      .filter(({ endsOn }) => endsOn !== null && endsOn < today)
      .map((bundle): Step => ({ day: bundle.endsOn ?? bundle.startsOn, phase: 2, bundle })),
  ].sort(stepOrder);

  let over = 0;
  let used = 0;
  let started = false;
  steps.forEach((step) => {
    if (step.phase === 1) {
      if (!started) {
        return;
      }
      used += step.minutes;
      let needed = step.minutes;
      const open = [...running.values()]
        .filter((bundle) => bundle.started && !bundle.ended && bundle.left > 0)
        .sort((a, b) => bundleTakeOrder(a.terms, b.terms));
      open.forEach((bundle) => {
        const taken = Math.min(needed, bundle.left);
        Object.assign(bundle, { left: bundle.left - taken, used: bundle.used + taken });
        needed -= taken;
      });
      over += needed;
      return;
    }
    const bundle = running.get(step.bundle.id);
    if (!bundle) {
      return;
    }
    if (step.phase === 0) {
      started = true;
      const madeUp = Math.min(over, bundle.terms.minutes);
      over -= madeUp;
      Object.assign(bundle, { started: true, used: madeUp, left: bundle.terms.minutes - madeUp });
      return;
    }
    Object.assign(bundle, { ended: true, expired: bundle.left, left: 0 });
  });

  const uses = bundles.map((terms): BundleUse => {
    const bundle = running.get(terms.id);
    return {
      id: terms.id,
      state: bundleState(terms, today),
      used: bundle?.used ?? 0,
      left: bundle?.left ?? 0,
      expired: bundle?.expired ?? 0,
    };
  });
  const left = uses.reduce((sum, use) => sum + (use.state === 'current' ? use.left : 0), 0);
  return {
    started,
    left: left - over,
    upcoming: bundles
      .filter((terms) => bundleState(terms, today) === 'upcoming')
      .reduce((sum, { minutes }) => sum + minutes, 0),
    used,
    bundles: uses,
  };
}

/**
 * How a balance stands: no balance before a bundle has started, used up when
 * nothing is left (or less than nothing: over), low when it's below the low
 * limit, and enough otherwise. Every screen that says a company's hours are
 * used up asks this, so they agree at exactly zero.
 *
 * @param balance - The balance.
 * @param lowMinutes - The low limit, in minutes (`hours.low_minutes`).
 * @returns Its level.
 */
export function hoursLevel(balance: HoursBalance, lowMinutes: number): HoursLevel {
  if (!balance.started) {
    return 'none';
  }
  if (balance.left <= 0) {
    return 'usedUp';
  }
  return balance.left < lowMinutes ? 'low' : 'enough';
}
