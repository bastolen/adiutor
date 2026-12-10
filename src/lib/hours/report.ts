/**
 * @file The months of the hours report on Reports: this month and the 11
 * before, as the days of Adiutor's default time zone, like the SLA report
 * (`REPORT_MONTHS`). Bundles count in the month of their first day, logged
 * time in the month it was worked. Pure: the service and the page pick the
 * same months from the same day.
 */
import { REPORT_MONTHS } from '@/lib/slas';

/** The days a report covers: from its first day up to, but not including, a day. */
export interface ReportPeriod {
  /** The one month it covers (`YYYY-MM`), or `null` for every month of the report. */
  month: string | null;
  /** Its first day, `YYYY-MM-DD`. */
  from: string;
  /** The day after its last day, `YYYY-MM-DD`. */
  until: string;
}

/**
 * The first day of the month after one.
 *
 * @param month - The month, `YYYY-MM`.
 * @returns The next month's first day, `YYYY-MM-DD`.
 */
function nextMonthStart(month: string): string {
  const [year = 0, number = 1] = month.split('-').map(Number);
  return number === 12
    ? `${String(year + 1).padStart(4, '0')}-01-01`
    : `${String(year).padStart(4, '0')}-${String(number + 1).padStart(2, '0')}-01`;
}

/**
 * The months of the report: the month of a day and the ones before it, as
 * many as the SLA report has, that month first.
 *
 * @param today - Today in the default time zone, `YYYY-MM-DD`.
 * @returns The months, `YYYY-MM`.
 */
export function reportMonths(today: string): string[] {
  const [year = 0, number = 1] = today.split('-').map(Number);
  return Array.from({ length: REPORT_MONTHS }, (_, back) => {
    const index = year * 12 + (number - 1) - back;
    return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
  });
}

/**
 * The days a report covers: one of its months when it's narrowed to one,
 * else every month of it. A month that isn't one of the report's counts as
 * none.
 *
 * @param today - Today in the default time zone, `YYYY-MM-DD`.
 * @param month - The month asked for, `YYYY-MM`, if any.
 * @returns The period.
 */
export function reportPeriod(today: string, month?: string | null): ReportPeriod {
  const months = reportMonths(today);
  const latest = months[0] ?? today.slice(0, 7);
  const earliest = months.at(-1) ?? latest;
  if (month && months.includes(month)) {
    return { month, from: `${month}-01`, until: nextMonthStart(month) };
  }
  return { month: null, from: `${earliest}-01`, until: nextMonthStart(latest) };
}
