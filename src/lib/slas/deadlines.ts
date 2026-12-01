/**
 * @file A request's SLA deadlines (decision 0061), worked out from its
 * history: when it was raised, its status changes, the staff's first reply
 * and the stretches its company was deactivated. The clock stands still
 * while the request waits for the company and while the company is
 * deactivated. The first staff reply decides the response, the first close
 * the resolution, for good: Done meets or misses it, Cancelled (or closing
 * before the first reply) ends it without an outcome unless it was already
 * past due. A decision from before the request had its deadline ends it too.
 * Free of zod and of server code.
 */
import { isClosedStatus, type RequestStatus } from '../requests';
import type { SlaCounting } from './values';
import { afterCounted, countedBetween, type Stretch, type WorkCalendar } from './work-calendar';

/** The two deadlines a request can have: to the staff's first response, and to resolution. */
export const DEADLINE_KINDS = ['response', 'resolution'] as const;

/** One of a request's deadlines (see {@link DEADLINE_KINDS}). */
export type DeadlineKind = (typeof DEADLINE_KINDS)[number];

/**
 * Whether a value is one of a request's deadlines, as a `deadline` entry
 * stores it.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link DEADLINE_KINDS}.
 */
export function isDeadlineKind(value: unknown): value is DeadlineKind {
  return (DEADLINE_KINDS as readonly unknown[]).includes(value);
}

/**
 * The states a deadline is stored in: counting, standing still, met, missed,
 * or ended without an outcome.
 */
export const DEADLINE_STATES = ['running', 'paused', 'met', 'missed', 'ended'] as const;

/** A deadline's stored state (see {@link DEADLINE_STATES}). */
export type DeadlineState = (typeof DEADLINE_STATES)[number];

/** The statuses that stop the clock: the request waits for the company. */
export const PAUSING_STATUSES: readonly RequestStatus[] = ['waiting', 'proposed'];

/** The share of a deadline's time left when it's due soon: the last quarter. */
export const DUE_SOON_SHARE = 0.25;

/** What a request's deadlines are worked out from. Moments are milliseconds since the epoch. */
export interface DeadlineFacts {
  /** When it was raised; it starts Open. */
  raisedAt: number;
  /** Whose request it is: a request the staff raised themselves has no response deadline. */
  raisedBySide: 'company' | 'staff';
  /** When it got its deadlines (raised, or its company given an SLA): an earlier decision ends them. */
  appliesFrom: number;
  /** Its status changes, oldest first. */
  statusChanges: readonly { at: number; to: RequestStatus }[];
  /** The staff's first reply the company reads, or `null`. */
  firstStaffReplyAt: number | null;
  /** The stretches its company was deactivated; an open one has no end. */
  inactivePeriods: readonly { startedAt: number; endedAt: number | null }[];
  /** Now. */
  now: number;
}

/** What an SLA promises for one deadline. */
export interface DeadlineTarget {
  /** How its time is counted. */
  counting: SlaCounting;
  /** How much time, in counted minutes. */
  minutes: number;
}

/** A deadline as worked out. */
export type WorkedOutDeadline =
  /** Counting now; `dueAt` is `null` when the calendar never counts that much. */
  | { state: 'running'; dueAt: number | null; soonAt: number | null; passedAt: number | null }
  /** Standing still, with the counted time left (below zero once it passed). */
  | { state: 'paused'; remainingMs: number; passedAt: number | null }
  /** Decided in time, with the counted time that was left then. */
  | { state: 'met'; decidedAt: number; remainingMs: number }
  /** Decided late, or closed after it passed, with the counted time over then (below zero). */
  | { state: 'missed'; decidedAt: number; passedAt: number; remainingMs: number }
  /** Decided without an outcome: cancelled, closed before the first reply, or before it applied. */
  | { state: 'ended'; decidedAt: number };

/**
 * Merges stretches that touch or overlap.
 *
 * @param stretches - The stretches, in any order.
 * @returns The same time as stretches that don't touch, in order.
 */
function merged(stretches: readonly Stretch[]): Stretch[] {
  const sorted = [...stretches].sort((a, b) => a[0] - b[0]);
  const result: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = result.at(-1);
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else if (end > start) {
      result.push([start, end]);
    }
  }
  return result;
}

/**
 * The stretches the clock stands still: while the request waits for the
 * company, and while the company is deactivated.
 *
 * @param facts - The request's history.
 * @returns The stretches, merged and in order.
 */
export function pausedStretches(facts: DeadlineFacts): Stretch[] {
  const stretches: Stretch[] = [];
  let status: RequestStatus = 'open';
  let since = facts.raisedAt;
  for (const change of facts.statusChanges) {
    if (PAUSING_STATUSES.includes(status)) {
      stretches.push([since, change.at]);
    }
    status = change.to;
    since = change.at;
  }
  if (PAUSING_STATUSES.includes(status)) {
    stretches.push([since, Infinity]);
  }
  for (const { startedAt, endedAt } of facts.inactivePeriods) {
    stretches.push([startedAt, endedAt ?? Infinity]);
  }
  return merged(stretches);
}

/**
 * The stretches the clock runs, from the raise up to a moment.
 *
 * @param from - When it was raised.
 * @param to - Up to when (`Infinity` while it runs on).
 * @param paused - The stretches it stands still.
 * @returns The stretches it runs, in order.
 */
function runningStretches(from: number, to: number, paused: readonly Stretch[]): Stretch[] {
  const running: Stretch[] = [];
  let cursor = from;
  for (const [start, end] of paused) {
    if (start >= to) {
      break;
    }
    if (start > cursor) {
      running.push([cursor, Math.min(start, to)]);
    }
    cursor = Math.max(cursor, end);
  }
  if (cursor < to) {
    running.push([cursor, to]);
  }
  return running;
}

/**
 * The moment a given amount of time has counted over some stretches, and how
 * much counted in them before it.
 *
 * @param calendar - The calendar.
 * @param counting - How time is counted.
 * @param stretches - The stretches the clock runs, in order.
 * @param amount - How much has to count, in milliseconds.
 * @returns The moment (`null` when the stretches don't hold that much), and the time counted in them in
 *   all (up to the moment when it's reached in a stretch without an end).
 */
function reach(
  calendar: WorkCalendar,
  counting: SlaCounting,
  stretches: readonly Stretch[],
  amount: number,
): { at: number | null; counted: number } {
  let counted = 0;
  let at: number | null = null;
  for (const [start, end] of stretches) {
    if (end === Infinity) {
      return { at: at ?? afterCounted(calendar, counting, start, amount - counted), counted };
    }
    const here = countedBetween(calendar, counting, start, end);
    if (at === null && counted + here >= amount) {
      at = afterCounted(calendar, counting, start, amount - counted);
    }
    counted += here;
  }
  return { at, counted };
}

/**
 * The first close of a request: the first change to Done or Cancelled.
 *
 * @param facts - The request's history.
 * @returns The moment and the status, or `null` while it was never closed.
 */
function firstClose(facts: DeadlineFacts): { at: number; to: RequestStatus } | null {
  return facts.statusChanges.find(({ to }) => isClosedStatus(to)) ?? null;
}

/**
 * Works out one of a request's deadlines.
 *
 * @param kind - Which deadline.
 * @param facts - The request's history.
 * @param target - What its SLA promises for it.
 * @param calendar - The calendar its time is counted with.
 * @returns The deadline, or `null` when the request has none of this kind (a response deadline on
 *   a request the staff raised themselves).
 */
export function workOutDeadline(
  kind: DeadlineKind,
  facts: DeadlineFacts,
  target: DeadlineTarget,
  calendar: WorkCalendar,
): WorkedOutDeadline | null {
  if (kind === 'response' && facts.raisedBySide !== 'company') {
    return null;
  }
  const amount = target.minutes * 60_000;
  const paused = pausedStretches(facts);
  const close = firstClose(facts);
  const reply = facts.firstStaffReplyAt;
  const decidedAt =
    kind === 'resolution'
      ? (close?.at ?? null)
      : Math.min(reply ?? Infinity, close?.at ?? Infinity);

  if (decidedAt !== null && decidedAt !== Infinity) {
    if (decidedAt < facts.appliesFrom) {
      return { state: 'ended', decidedAt };
    }
    const { at: passedAt, counted } = reach(
      calendar,
      target.counting,
      runningStretches(facts.raisedAt, decidedAt, paused),
      amount,
    );
    const remainingMs = amount - counted;
    const late = passedAt !== null && passedAt < decidedAt;
    if (late) {
      return { state: 'missed', decidedAt, passedAt, remainingMs };
    }
    // A reply meets the response; Done meets the resolution. Anything else just ends it.
    const met = kind === 'response' ? reply === decidedAt : close?.to === 'done';
    return met ? { state: 'met', decidedAt, remainingMs } : { state: 'ended', decidedAt };
  }

  const { now } = facts;
  const pausedNow = paused.some(([start, end]) => start <= now && now < end);
  if (pausedNow) {
    const { at, counted } = reach(
      calendar,
      target.counting,
      runningStretches(facts.raisedAt, now, paused),
      amount,
    );
    return { state: 'paused', remainingMs: amount - counted, passedAt: at };
  }
  const running = runningStretches(facts.raisedAt, Infinity, paused);
  const dueAt = reach(calendar, target.counting, running, amount).at;
  const soonAt = reach(calendar, target.counting, running, amount * (1 - DUE_SOON_SHARE)).at;
  return {
    state: 'running',
    dueAt,
    soonAt,
    passedAt: dueAt !== null && dueAt <= now ? dueAt : null,
  };
}

/** How a deadline stands for its reader, now. */
export type DeadlineStatus =
  'on_track' | 'due_soon' | 'overdue' | 'paused' | 'met' | 'missed' | 'ended';

/**
 * How a stored deadline stands now: a running one is overdue once its due
 * moment passed and due soon in its last quarter. Kept apart from working it
 * out, so pages decide this when they're read.
 *
 * @param deadline - The deadline's state and its due and soon moments.
 * @param deadline.state - Its state.
 * @param deadline.dueAt - When it's due, while it runs.
 * @param deadline.soonAt - When it's due soon, while it runs.
 * @param now - Now.
 * @returns How it stands.
 */
export function deadlineStatus(
  deadline: { state: WorkedOutDeadline['state']; dueAt: number | null; soonAt: number | null },
  now: number,
): DeadlineStatus {
  if (deadline.state !== 'running') {
    return deadline.state;
  }
  if (deadline.dueAt !== null && deadline.dueAt <= now) {
    return 'overdue';
  }
  if (deadline.soonAt !== null && deadline.soonAt <= now) {
    return 'due_soon';
  }
  return 'on_track';
}

/** The statuses a list shows a label for: the ones that ask for attention, or say why not. */
const LABELLED_STATUSES: readonly DeadlineStatus[] = ['due_soon', 'overdue', 'missed', 'paused'];

/** A label a list shows under a request's title: which deadline, and how it stands. */
export interface DeadlineLabel {
  /** Which deadline. */
  kind: DeadlineKind;
  /** How it stands. */
  status: 'due_soon' | 'overdue' | 'missed' | 'paused';
}

/**
 * The labels a list shows for a request's deadlines: one per deadline that's
 * due soon, overdue, missed or paused, the response first. A deadline on
 * track, met or ended needs none.
 *
 * @param deadlines - The request's deadlines and how each stands.
 * @returns The labels, at most two.
 */
export function deadlineLabels(
  deadlines: readonly { kind: DeadlineKind; status: DeadlineStatus }[],
): DeadlineLabel[] {
  return DEADLINE_KINDS.flatMap((kind) => {
    const status = deadlines.find((deadline) => deadline.kind === kind)?.status;
    return status && LABELLED_STATUSES.includes(status)
      ? [{ kind, status: status as DeadlineLabel['status'] }]
      : [];
  });
}

/**
 * What a list of requests can be narrowed down to by its deadlines, for the
 * staff: the requests with a deadline that's overdue (running and past due).
 */
export const DEADLINE_FILTERS = ['overdue'] as const;

/** One filter of {@link DEADLINE_FILTERS}. */
export type DeadlineFilter = (typeof DEADLINE_FILTERS)[number];

/**
 * Whether a value is one of the {@link DEADLINE_FILTERS}.
 *
 * @param value - The value to check, e.g. a query parameter.
 * @returns Whether it is.
 */
export function isDeadlineFilter(value: unknown): value is DeadlineFilter {
  return (DEADLINE_FILTERS as readonly unknown[]).includes(value);
}
