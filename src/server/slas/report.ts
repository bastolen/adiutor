/**
 * @file SLA reports (decision 0061): how many response and resolution
 * deadlines were met and missed, per month (this month and the 11 before, in
 * the default time zone) and per request type, for one company or for every
 * company. A met deadline counts in the month of the reply or close that met
 * it; a missed one in the month it passed, also while its request is still
 * open. A deadline that ended without an outcome counts for neither.
 *
 * A company's report is for whoever reads its SLA tab (`showsCompanySla`:
 * the staff, and its own people once it has an SLA); the report across
 * companies is for the staff (`reports:view`). The same conditions narrow the
 * list a report's number links to (`outcomeCondition`).
 */
import { and, asc, count, eq, notInArray, type SQL, sql } from 'drizzle-orm';

import { requestDeadline, requestType } from '@/db/schema';
import { getGlobalPermissions } from '@/lib/authz/permissions';
import { type DeadlineKind, REPORT_MONTHS, type ReportResult } from '@/lib/slas';

import { assertPermission, getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { readSettings } from '../settings';
import { showsCompanySla } from './company-sla';

/** How many deadlines of one kind were met and missed. */
export interface ReportCount {
  /** Met in time. */
  met: number;
  /** Missed. */
  missed: number;
}

/** One row of a report: its response and resolution deadlines. */
export type ReportRow = Record<DeadlineKind, ReportCount>;

/** An SLA report. */
export interface SlaReport {
  /** The company it's for, or `null` for every company. */
  company: { id: string; name: string; slug: string } | null;
  /** The key of the request type it's narrowed to, or `null` for every type. */
  type: string | null;
  /** The zone its months are in. */
  timeZone: string;
  /** Each month (`YYYY-MM`), this month first. */
  months: ({ month: string } & ReportRow)[];
  /** Each request type with any deadline met or missed in those months, by name, with its totals. */
  types: ({ key: string; name: string } & ReportRow)[];
}

/**
 * The moment a deadline passed: when it was worked out as passed, or when it
 * was due for one that runs and hasn't been worked out since.
 */
const PASSED = sql`coalesce(${requestDeadline.passedAt}, case when ${requestDeadline.state} = 'running' and ${requestDeadline.dueAt} <= now() then ${requestDeadline.dueAt} end)`;

/**
 * The first moment a report counts: the start of the month 11 months before
 * this one, in a zone.
 *
 * @param zone - The zone.
 * @returns The moment, in SQL.
 */
function reportStart(zone: string): SQL {
  return sql`((date_trunc('month', now() at time zone ${zone}) - make_interval(months => ${REPORT_MONTHS - 1})) at time zone ${zone})`;
}

/**
 * The moment an outcome counts at: the decision for a met deadline, the
 * moment it passed for a missed one.
 *
 * @param result - Met or missed.
 * @returns The moment, in SQL.
 */
function outcomeMoment(result: ReportResult): SQL {
  return result === 'met' ? sql`${requestDeadline.decidedAt}` : PASSED;
}

/**
 * The month a moment is in, in a zone, as `YYYY-MM`.
 *
 * @param moment - The moment.
 * @param zone - The zone.
 * @returns The month, in SQL.
 */
function monthIn(moment: SQL, zone: string): SQL<string> {
  return sql<string>`to_char(${moment} at time zone ${zone}, 'YYYY-MM')`;
}

/**
 * Which deadlines count as an outcome: met ones by their decision, missed
 * ones (decided late, or passed while they run or stand still) by the moment
 * they passed; in one month, or in a report's months.
 *
 * @param result - Met or missed.
 * @param zone - The zone months are in.
 * @param month - One month (`YYYY-MM`), or `null` for this month and the 11 before.
 * @returns The condition on `request_deadline`.
 */
export function outcomeCondition(result: ReportResult, zone: string, month: string | null): SQL {
  const moment = outcomeMoment(result);
  return and(
    result === 'met'
      ? eq(requestDeadline.state, 'met')
      : notInArray(requestDeadline.state, ['met', 'ended']),
    sql`${moment} <= now()`,
    month === null
      ? sql`${moment} >= ${reportStart(zone)}`
      : sql`${monthIn(moment, zone)} = ${month}`,
  ) as SQL;
}

/**
 * Reads the default time zone, which reports' months are in.
 *
 * @param ctx - Service context.
 * @returns The zone.
 */
export async function reportTimeZone(ctx: ServiceContext): Promise<string> {
  return (await readSettings(ctx.db, ['staff.default_time_zone']))['staff.default_time_zone'];
}

/**
 * An empty row.
 *
 * @returns Nothing met or missed.
 */
const emptyRow = (): ReportRow => ({
  response: { met: 0, missed: 0 },
  resolution: { met: 0, missed: 0 },
});

/**
 * Loads an SLA report: for one company to whoever reads its SLA tab, for
 * every company to the staff with `reports:view`; narrowed to one request
 * type when one is given.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param options - What it's for.
 * @param options.company - One company (its ID or URL name), or none for every company.
 * @param options.type - One request type's key, or none for every type; a key no type has
 *   counts nothing.
 * @returns The report.
 * @throws {ServiceError} `not_found` for a company whose SLA tab the reader doesn't get, and
 *   `forbidden` for the report across companies without `reports:view`.
 */
export async function getSlaReport(
  ctx: ServiceContext,
  actor: Actor,
  options: { company?: string | null; type?: string | null } = {},
): Promise<SlaReport> {
  let company: SlaReport['company'] = null;
  if (options.company) {
    const access = await getCompanyAccess(ctx.db, actor, options.company);
    if (!(await showsCompanySla(ctx, access))) {
      throw notFoundError();
    }
    company = { id: access.company.id, name: access.company.name, slug: access.company.slug };
  } else {
    assertPermission(getGlobalPermissions(actor), 'reports:view');
  }
  const type = options.type || null;
  const timeZone = await reportTimeZone(ctx);
  const scope = and(
    company ? eq(requestDeadline.companyId, company.id) : undefined,
    type ? eq(requestDeadline.typeKey, type) : undefined,
  );
  /**
   * Counts one result per deadline, type and month.
   *
   * @param result - Met or missed.
   * @returns The counts.
   */
  const counted = (result: ReportResult) =>
    ctx.db
      .select({
        kind: requestDeadline.kind,
        type: requestDeadline.typeKey,
        month: monthIn(outcomeMoment(result), timeZone),
        total: count(),
      })
      .from(requestDeadline)
      .where(and(outcomeCondition(result, timeZone, null), scope))
      // By position: the month's expression holds the zone as a parameter of its own.
      .groupBy(sql`1, 2, 3`);
  const [met, missed, monthRows, typeRows] = await Promise.all([
    counted('met'),
    counted('missed'),
    ctx.db.execute<{ month: string }>(
      sql`select to_char(m, 'YYYY-MM') as month from generate_series(date_trunc('month', now() at time zone ${timeZone}) - make_interval(months => ${REPORT_MONTHS - 1}), date_trunc('month', now() at time zone ${timeZone}), interval '1 month') as m order by m desc`,
    ),
    ctx.db
      .select({ key: requestType.key, name: requestType.name })
      .from(requestType)
      .orderBy(asc(requestType.position), asc(requestType.key)),
  ]);
  const months = new Map(monthRows.rows.map(({ month }) => [month, emptyRow()]));
  const types = new Map<string, ReportRow>();
  (['met', 'missed'] as const).forEach((result) => {
    (result === 'met' ? met : missed).forEach((row) => {
      const byMonth = months.get(row.month);
      if (byMonth) {
        byMonth[row.kind][result] += row.total;
      }
      const byType = types.get(row.type) ?? emptyRow();
      byType[row.kind][result] += row.total;
      types.set(row.type, byType);
    });
  });
  return {
    company,
    type,
    timeZone,
    months: [...months].map(([month, row]) => ({ month, ...row })),
    types: typeRows.flatMap(({ key, name }) => {
      const row = types.get(key);
      return row ? [{ key, name, ...row }] : [];
    }),
  };
}
