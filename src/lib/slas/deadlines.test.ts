/**
 * @file Tests for working out a request's deadlines: running, due soon,
 * overdue; standing still while it waits for the company or its company is
 * deactivated; the first reply and the first close deciding them for good;
 * decisions from before the deadline applied; a request the staff raised
 * themselves; and business hours.
 */
import { describe, expect, it } from 'vitest';

import type { RequestStatus } from '../requests';
import {
  deadlineLabels,
  deadlineStatus,
  type DeadlineFacts,
  pausedStretches,
  workOutDeadline,
} from './deadlines';
import { DEFAULT_BUSINESS_HOURS } from './values';
import type { WorkCalendar } from './work-calendar';

/** One hour in milliseconds. */
const HOUR = 60 * 60_000;

/** A calendar in UTC, 09:00 to 17:00 on weekdays. */
const CALENDAR: WorkCalendar = {
  timeZone: 'UTC',
  hours: DEFAULT_BUSINESS_HOURS,
  closedDays: new Set(),
};

/** Monday 7 December 2026, 09:00 UTC: when the requests below are raised. */
const RAISED = Date.UTC(2026, 11, 7, 9);

/**
 * A request's history: raised at {@link RAISED} by the company, with what
 * the test changes.
 *
 * @param facts - What differs.
 * @returns The history.
 */
function history(facts: Partial<DeadlineFacts> = {}): DeadlineFacts {
  return {
    raisedAt: RAISED,
    raisedBySide: 'company',
    appliesFrom: RAISED,
    statusChanges: [],
    firstStaffReplyAt: null,
    inactivePeriods: [],
    now: RAISED + HOUR,
    ...facts,
  };
}

/**
 * A status change some hours after the raise.
 *
 * @param hours - How many hours after it.
 * @param to - The new status.
 * @returns The change.
 */
const change = (hours: number, to: RequestStatus) => ({ at: RAISED + hours * HOUR, to });

/** Four hours counted on all days. */
const FOUR_HOURS = { counting: 'all_days', minutes: 240 } as const;

describe('a running deadline', () => {
  it('is due when its time has counted, and due soon in its last quarter', () => {
    const worked = workOutDeadline('resolution', history(), FOUR_HOURS, CALENDAR);

    expect(worked).toEqual({
      state: 'running',
      dueAt: RAISED + 4 * HOUR,
      soonAt: RAISED + 3 * HOUR,
      passedAt: null,
    });
  });

  it('says it passed once now is past its due moment', () => {
    expect(
      workOutDeadline('resolution', history({ now: RAISED + 5 * HOUR }), FOUR_HOURS, CALENDAR),
    ).toMatchObject({ state: 'running', passedAt: RAISED + 4 * HOUR });
  });

  it('counts only business hours: four hours from 16:00 end at 12:00 the next day', () => {
    const worked = workOutDeadline(
      'resolution',
      history({
        raisedAt: RAISED + 7 * HOUR,
        appliesFrom: RAISED + 7 * HOUR,
        now: RAISED + 7 * HOUR,
      }),
      { counting: 'business_hours', minutes: 240 },
      CALENDAR,
    );
    expect(worked).toMatchObject({ dueAt: Date.UTC(2026, 11, 8, 12) });
  });
});

describe('the clock standing still', () => {
  it('leaves out the time a request waited for the company', () => {
    const facts = history({
      statusChanges: [change(1, 'waiting'), change(3, 'in_progress')],
      now: RAISED + 3 * HOUR,
    });

    expect(pausedStretches(facts)).toEqual([[RAISED + HOUR, RAISED + 3 * HOUR]]);
    expect(workOutDeadline('resolution', facts, FOUR_HOURS, CALENDAR)).toMatchObject({
      state: 'running',
      dueAt: RAISED + 6 * HOUR,
    });
  });

  it('stands still while it waits, with the time left (below zero once it passed)', () => {
    const waiting = history({ statusChanges: [change(1, 'proposed')], now: RAISED + 2 * HOUR });
    expect(workOutDeadline('resolution', waiting, FOUR_HOURS, CALENDAR)).toEqual({
      state: 'paused',
      remainingMs: 3 * HOUR,
      passedAt: null,
    });

    const late = history({ statusChanges: [change(5, 'waiting')], now: RAISED + 6 * HOUR });
    expect(workOutDeadline('resolution', late, FOUR_HOURS, CALENDAR)).toEqual({
      state: 'paused',
      remainingMs: -HOUR,
      passedAt: RAISED + 4 * HOUR,
    });
  });

  it('leaves out the time the company was deactivated, overlapping a wait or not', () => {
    const facts = history({
      statusChanges: [change(1, 'waiting'), change(3, 'in_progress')],
      inactivePeriods: [{ startedAt: RAISED + 2 * HOUR, endedAt: RAISED + 4 * HOUR }],
      now: RAISED + 4 * HOUR,
    });

    expect(pausedStretches(facts)).toEqual([[RAISED + HOUR, RAISED + 4 * HOUR]]);
    expect(workOutDeadline('resolution', facts, FOUR_HOURS, CALENDAR)).toMatchObject({
      dueAt: RAISED + 7 * HOUR,
    });
    // Deactivated now: standing still.
    expect(
      workOutDeadline(
        'resolution',
        history({
          inactivePeriods: [{ startedAt: RAISED + HOUR, endedAt: null }],
          now: RAISED + 2 * HOUR,
        }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toMatchObject({ state: 'paused', remainingMs: 3 * HOUR });
  });
});

describe('deciding a deadline', () => {
  it('meets the response with a staff reply in time, and misses it with a late one', () => {
    expect(
      workOutDeadline(
        'response',
        history({ firstStaffReplyAt: RAISED + HOUR }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toEqual({ state: 'met', decidedAt: RAISED + HOUR, remainingMs: 3 * HOUR });
    expect(
      workOutDeadline(
        'response',
        history({ firstStaffReplyAt: RAISED + 5 * HOUR }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toEqual({
      state: 'missed',
      decidedAt: RAISED + 5 * HOUR,
      passedAt: RAISED + 4 * HOUR,
      remainingMs: -HOUR,
    });
  });

  it('meets the resolution with Done in time, and keeps it after a reopening', () => {
    const facts = history({
      statusChanges: [change(2, 'done'), change(3, 'open')],
      now: RAISED + 10 * HOUR,
    });
    expect(workOutDeadline('resolution', facts, FOUR_HOURS, CALENDAR)).toEqual({
      state: 'met',
      decidedAt: RAISED + 2 * HOUR,
      remainingMs: 2 * HOUR,
    });
  });

  it('ends without an outcome when cancelled in time, and misses when cancelled late', () => {
    expect(
      workOutDeadline(
        'resolution',
        history({ statusChanges: [change(2, 'cancelled')] }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toEqual({ state: 'ended', decidedAt: RAISED + 2 * HOUR });
    expect(
      workOutDeadline(
        'resolution',
        history({ statusChanges: [change(6, 'cancelled')] }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toMatchObject({ state: 'missed', passedAt: RAISED + 4 * HOUR });
  });

  it('ends the response when the request is closed before the first reply', () => {
    expect(
      workOutDeadline(
        'response',
        history({ statusChanges: [change(1, 'done')] }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toEqual({ state: 'ended', decidedAt: RAISED + HOUR });
  });

  it('ends a deadline decided before it applied', () => {
    expect(
      workOutDeadline(
        'response',
        history({ firstStaffReplyAt: RAISED + 5 * HOUR, appliesFrom: RAISED + 6 * HOUR }),
        FOUR_HOURS,
        CALENDAR,
      ),
    ).toEqual({ state: 'ended', decidedAt: RAISED + 5 * HOUR });
  });

  it('gives a request the staff raised themselves no response deadline', () => {
    expect(
      workOutDeadline('response', history({ raisedBySide: 'staff' }), FOUR_HOURS, CALENDAR),
    ).toBeNull();
    expect(
      workOutDeadline('resolution', history({ raisedBySide: 'staff' }), FOUR_HOURS, CALENDAR),
    ).toMatchObject({ state: 'running' });
  });
});

describe('deadlineStatus', () => {
  it('reads a running deadline as on track, due soon or overdue now', () => {
    const running = { state: 'running', dueAt: 100, soonAt: 75 } as const;
    expect(deadlineStatus(running, 50)).toBe('on_track');
    expect(deadlineStatus(running, 80)).toBe('due_soon');
    expect(deadlineStatus(running, 100)).toBe('overdue');
  });

  it('reads every other state as itself', () => {
    expect(deadlineStatus({ state: 'paused', dueAt: null, soonAt: null }, 0)).toBe('paused');
    expect(deadlineStatus({ state: 'missed', dueAt: null, soonAt: null }, 0)).toBe('missed');
  });
});

describe('deadlineLabels', () => {
  it('labels the deadlines that ask for attention or are paused, the response first', () => {
    expect(
      deadlineLabels([
        { kind: 'resolution', status: 'due_soon' },
        { kind: 'response', status: 'overdue' },
      ]),
    ).toEqual([
      { kind: 'response', status: 'overdue' },
      { kind: 'resolution', status: 'due_soon' },
    ]);
    expect(deadlineLabels([{ kind: 'resolution', status: 'paused' }])).toEqual([
      { kind: 'resolution', status: 'paused' },
    ]);
    expect(deadlineLabels([{ kind: 'response', status: 'missed' }])).toEqual([
      { kind: 'response', status: 'missed' },
    ]);
  });

  it('leaves out a deadline on track, met or ended', () => {
    expect(
      deadlineLabels([
        { kind: 'response', status: 'met' },
        { kind: 'resolution', status: 'on_track' },
      ]),
    ).toEqual([]);
    expect(deadlineLabels([{ kind: 'resolution', status: 'ended' }])).toEqual([]);
  });
});
