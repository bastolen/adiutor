/**
 * @file The Requests report's response and solution times (`docs/reports.md`):
 * the median time from raising a request to the staff's first reply
 * (`STAFF_REPLY`, the reply that meets its response deadline), for requests
 * the company's side raised, and to the first time it was solved (the change
 * the Solved column counts, `CHANGES.solved`), in minutes of clock time. Each counts in the month of that reply or change, in the
 * default time zone. A median can't be added up from other medians, so the
 * database works out each month's, each type's and each company's
 * (`percentile_cont`).
 */
import { and, eq, min, type SQL, sql } from 'drizzle-orm';

import { request, requestEntry } from '@/db/schema';
import { defined } from '@/lib/defined';
import { NO_TIMES, type RequestTimes, wholeMinutes } from '@/lib/reports';

import type { ServiceContext } from '../context';
import { STAFF_REPLY } from '../requests';
import { CHANGES } from './changes';

/** The medians the report reads, in whole minutes. */
export interface TimesReading {
  /** Each month's (`YYYY-MM`) with any. */
  months: Map<string, RequestTimes>;
  /** Each request type's over the period, by its key. */
  types: Map<string, RequestTimes>;
  /** Each company's over the period, by its ID; `null` for the internal requests. */
  companies: Map<string | null, RequestTimes>;
}

/** Which of the times a reading is about. */
type Measure = keyof RequestTimes;

/**
 * The entries that end each time, with the requests it counts: the staff's
 * replies to requests the company's side raised (someone at the company, or
 * the staff for them), and the changes that solve a request (from a status
 * that's worked on to Done; one from Cancelled isn't a solution).
 */
const ENDS: Record<Measure, SQL> = {
  firstResponse: defined(
    and(STAFF_REPLY, eq(request.createdBySide, 'company')),
    'the condition of a first response',
  ),
  solution: CHANGES.solved,
};

/** What the report reads its times for. */
export interface TimesScope {
  /** The condition on `request` the report is narrowed to: a company, the internal requests, a type. */
  narrowed: SQL | undefined;
  /** The first moment the report counts: its first month's first day, in the zone. */
  start: SQL;
  /** The default time zone, which the months are in. */
  timeZone: string;
  /** The one month the totals cover (`YYYY-MM`), or `null` for every month of the report. */
  periodMonth: string | null;
}

/**
 * Reads one of the times: its median per month and, over the period, per
 * type and per company.
 *
 * @param ctx - Service context.
 * @param measure - Which time.
 * @param scope - What to read it for.
 * @param scope.narrowed - The condition on `request` the report is narrowed to.
 * @param scope.start - The first moment the report counts.
 * @param scope.timeZone - The default time zone, which the months are in.
 * @param scope.periodMonth - The one month the totals cover, or `null` for every month.
 * @returns The medians in whole minutes, by month, by type and by company.
 */
async function readMeasure(
  ctx: ServiceContext,
  measure: Measure,
  { narrowed, start, timeZone, periodMonth }: TimesScope,
) {
  // Each request's first entry that ends the time, with when it was raised.
  const firsts = ctx.db.$with('firsts').as(
    ctx.db
      .select({
        type: request.type,
        companyId: request.companyId,
        raisedAt: request.createdAt,
        at: min(requestEntry.createdAt).as('at'),
      })
      .from(requestEntry)
      .innerJoin(request, eq(request.id, requestEntry.requestId))
      .where(and(ENDS[measure], narrowed))
      .groupBy(request.id),
  );
  const median = sql<
    number | string | null
  >`percentile_cont(0.5) within group (order by extract(epoch from (${firsts.at} - ${firsts.raisedAt})) / 60)`;
  const month = sql<string>`to_char(${firsts.at} at time zone ${timeZone}, 'YYYY-MM')`;
  const [byMonth, totals] = await Promise.all([
    ctx.db
      .with(firsts)
      .select({ month, median })
      .from(firsts)
      .where(sql`${firsts.at} >= ${start}`)
      // By position: the month's expression holds the zone as a parameter of its own.
      .groupBy(sql`1`),
    ctx.db
      .with(firsts)
      .select({
        type: firsts.type,
        companyId: firsts.companyId,
        // 1 on the rows of a type, where the company is left out; 0 on a company's.
        ofType: sql<number>`grouping(${firsts.companyId})`.mapWith(Number),
        median,
      })
      .from(firsts)
      .where(periodMonth ? sql`${month} = ${periodMonth}` : sql`${firsts.at} >= ${start}`)
      .groupBy(sql`grouping sets ((${firsts.type}), (${firsts.companyId}))`),
  ]);
  return {
    months: new Map(byMonth.map((row) => [row.month, wholeMinutes(row.median)])),
    types: new Map(
      totals.flatMap((row) => (row.ofType === 1 ? [[row.type, wholeMinutes(row.median)]] : [])),
    ),
    companies: new Map(
      totals.flatMap((row) =>
        row.ofType === 0 ? [[row.companyId, wholeMinutes(row.median)]] : [],
      ),
    ),
  };
}

/**
 * Sets one of the times in a map of times.
 *
 * @param map - The times, by key.
 * @param key - Whose time it is.
 * @param measure - Which time.
 * @param minutes - The median, in whole minutes.
 */
function setTime<K>(
  map: Map<K, RequestTimes>,
  key: K,
  measure: Measure,
  minutes: number | null,
): void {
  map.set(key, { ...(map.get(key) ?? NO_TIMES), [measure]: minutes });
}

/**
 * Reads the report's response and solution times: their medians per month
 * and, over the period, per type and per company.
 *
 * @param ctx - Service context.
 * @param scope - What to read them for.
 * @returns The medians in whole minutes; a month, type or company without
 *   any is left out.
 */
export async function readRequestTimes(
  ctx: ServiceContext,
  scope: TimesScope,
): Promise<TimesReading> {
  const measures = ['firstResponse', 'solution'] as const;
  const readings = await Promise.all(measures.map((measure) => readMeasure(ctx, measure, scope)));
  const reading: TimesReading = { months: new Map(), types: new Map(), companies: new Map() };
  measures.forEach((measure, index) => {
    const read = readings[index];
    if (!read) {
      return;
    }
    read.months.forEach((minutes, key) => setTime(reading.months, key, measure, minutes));
    read.types.forEach((minutes, key) => setTime(reading.types, key, measure, minutes));
    read.companies.forEach((minutes, key) => setTime(reading.companies, key, measure, minutes));
  });
  return reading;
}
