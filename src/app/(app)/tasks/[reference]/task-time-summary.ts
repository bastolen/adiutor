/**
 * @file How much time a task has had against how much it's estimated to
 * take, as the arguments of the `tasks.detail.time.summary` message, which
 * the Time section's heading and the Details card's Time row share: no
 * estimate and nothing logged, only an estimate, only time logged, both, or
 * more time than the estimate. Pure: the caller words the durations.
 */

/** What the `tasks.detail.time.summary` message takes. */
export interface TimeSummary {
  /** Which sentence it is: `none`, `estimate`, `logged`, `over` or `of`. */
  kind: 'none' | 'estimate' | 'logged' | 'over' | 'of';
  /** The time logged, as the reader reads it. */
  total: string;
  /** The estimate, as the reader reads it; empty for none. */
  estimate: string;
  /** How far the logged time passes the estimate; empty unless it does. */
  over: string;
}

/**
 * Works out which sentence says how a task's logged time stands against its
 * estimate, with its durations worded.
 *
 * @param estimateMinutes - The estimate in minutes, or `null` for none.
 * @param totalMinutes - The minutes logged.
 * @param duration - Words a time in minutes, e.g. "1 h 30 min".
 * @returns The message's arguments.
 */
export default function timeSummary(
  estimateMinutes: number | null,
  totalMinutes: number,
  duration: (minutes: number) => string,
): TimeSummary {
  const total = duration(totalMinutes);
  if (estimateMinutes === null) {
    return { kind: totalMinutes === 0 ? 'none' : 'logged', total, estimate: '', over: '' };
  }
  const estimate = duration(estimateMinutes);
  if (totalMinutes === 0) {
    return { kind: 'estimate', total, estimate, over: '' };
  }
  if (totalMinutes > estimateMinutes) {
    return { kind: 'over', total, estimate, over: duration(totalMinutes - estimateMinutes) };
  }
  return { kind: 'of', total, estimate, over: '' };
}
