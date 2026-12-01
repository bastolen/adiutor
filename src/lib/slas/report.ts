/**
 * @file What an SLA report counts (decision 0061), shared by the report and
 * the list its numbers link to: a deadline's outcome (met or missed, of the
 * response or the resolution) and the month it counts in (`YYYY-MM`, in the
 * default time zone), over this month and the 11 before. Free of zod and of
 * server code.
 */
import { DEADLINE_KINDS, type DeadlineKind } from './deadlines';

/** How many months a report covers: this month and the ones before it. */
export const REPORT_MONTHS = 12;

/** How a deadline counts in a report: met in time, or missed. */
export type ReportResult = 'met' | 'missed';

/** The outcomes a report counts, as the list's `outcome` parameter names them. */
export const REPORT_OUTCOMES = [
  'response-met',
  'response-missed',
  'resolution-met',
  'resolution-missed',
] as const;

/** One of the {@link REPORT_OUTCOMES}. */
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

/**
 * Whether a value is one of the {@link REPORT_OUTCOMES}.
 *
 * @param value - The value to check, e.g. a query parameter.
 * @returns Whether it is.
 */
export function isReportOutcome(value: unknown): value is ReportOutcome {
  return (REPORT_OUTCOMES as readonly unknown[]).includes(value);
}

/**
 * An outcome's deadline and result.
 *
 * @param outcome - The outcome.
 * @returns Which deadline, and whether it was met or missed.
 */
export function outcomeParts(outcome: ReportOutcome): { kind: DeadlineKind; result: ReportResult } {
  const [kind = DEADLINE_KINDS[0], result] = outcome.split('-') as [DeadlineKind, string];
  return { kind, result: result === 'met' ? 'met' : 'missed' };
}

/**
 * The outcome of a deadline and a result.
 *
 * @param kind - Which deadline.
 * @param result - Met or missed.
 * @returns The outcome, as the list's `outcome` parameter names it.
 */
export function reportOutcome(kind: DeadlineKind, result: ReportResult): ReportOutcome {
  return `${kind}-${result}`;
}

/** A month as a report names it, `YYYY-MM`. */
const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Whether a value is a month as a report names it (`YYYY-MM`).
 *
 * @param value - The value to check, e.g. a query parameter.
 * @returns Whether it is.
 */
export function isReportMonth(value: unknown): value is string {
  return typeof value === 'string' && MONTH.test(value);
}

/**
 * The share of deadlines met, from 0 to 1.
 *
 * @param met - How many were met.
 * @param missed - How many were missed.
 * @returns The share, or `null` when none were decided either way.
 */
export function metShare(met: number, missed: number): number | null {
  const total = met + missed;
  return total === 0 ? null : met / total;
}
