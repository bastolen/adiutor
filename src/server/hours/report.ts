/**
 * @file The hours report on the Hours tab of Reports (decisions 0066 and
 * 0068): per month (this month and the 11 before) the hours reserved and the
 * time logged, counted and not counted, across every company and internal
 * request; the same per company for those months or one of them, with the
 * time on internal requests apart; and what each company with a bundle has
 * left today. Bundles count in the month of their first day, time in the
 * month it was worked, both as the days of Adiutor's default time zone;
 * removed time and removed bundles count for nothing, and logged time counts
 * as it's rounded, so logged is counted plus not counted.
 *
 * Only while logging time is on, and only for the staff with `reports:view`
 * and `hours:view` who read the staff's details of time in every company
 * (`requests:view-internal`): the report holds time a company doesn't see.
 * The CSV files (`export.ts`) take the same check with `hours:manage`.
 * Nothing here imports the requests' services.
 */
import { and, asc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';

import { company, hoursBundle, request, requestTime } from '@/db/schema';
import {
  getGlobalPermissions,
  getStaffPermissionsInCompanies,
  type Permission,
} from '@/lib/authz/permissions';
import { todayIn } from '@/lib/calendar';
import {
  type BundleTerms,
  type DayUsage,
  hoursBalance,
  type HoursLevel,
  hoursLevel,
  type ReportPeriod,
  reportMonths,
  reportPeriod,
} from '@/lib/hours';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import {
  HOURS_BALANCES_TABLE,
  HOURS_COMPANIES_TABLE,
  type HoursBalanceSort,
  type HoursCompanySort,
} from '@/lib/tables/tables';

import { assertPermission } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { slicePage, textOrder } from '../pagination';
import { readSettings } from '../settings';
import { companyOfTime } from './company-time';
import { type HoursSettings, readHoursSettings } from './settings';

/** The hours of one row of the report, in minutes. */
export interface HoursRow {
  /** The hours of the bundles whose first day falls in it (removed ones left out). */
  reserved: number;
  /** The time worked in it, as it's rounded (removed time left out). */
  logged: number;
  /** The logged time that counts. */
  counted: number;
  /** The logged time that doesn't count. */
  notCounted: number;
}

/** A company as the report names it. */
export interface ReportCompany {
  /** Its ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Its URL name, for the link to its Hours tab. */
  slug: string;
  /** Whether it's deactivated. */
  deactivated: boolean;
}

/** What a company with a bundle has left today. */
export interface HoursBalanceRow extends ReportCompany {
  /** Whether a bundle of it has started: before that it has no balance. */
  started: boolean;
  /** The minutes left, below zero when over. */
  left: number;
  /** The minutes of bundles that start later. */
  upcoming: number;
  /** How it stands against the low limit. */
  level: HoursLevel;
}

/** The hours report. */
export interface HoursReport {
  /** The default time zone, whose days the months follow. */
  timeZone: string;
  /** What reserved hours are low below, in minutes. */
  lowMinutes: number;
  /** Each month of the report (`YYYY-MM`), this month first, across every company and internal request. */
  months: ({ month: string } & HoursRow)[];
  /** The days the companies' rows cover: every month of the report, or one. */
  period: ReportPeriod;
  /** Each company with hours reserved or time logged in the period, one page of them. */
  companies: Paged<ReportCompany & HoursRow>;
  /** The time on internal requests in the period, or `null` when there's none. */
  internal: HoursRow | null;
  /**
   * The time on the requests of companies deleted for good in the period
   * (decision 0104), in one row, or `null` when there's none: it stays in
   * the totals.
   */
  deletedCompanies: HoursRow | null;
  /** What each company with a bundle has left today, one page of them. */
  balances: Paged<HoursBalanceRow>;
  /** Whether the reader downloads the time and the bundles as CSV files (`hours:manage`). */
  mayExport: boolean;
}

/**
 * Whether the reader gets the report, without throwing: the staff with
 * `reports:view` and a permission of the hours who read the staff's details
 * of time in every company.
 *
 * @param actor - The reader.
 * @param permission - `hours:view` to read the report, `hours:manage` for its files.
 * @returns Whether they get it.
 */
function readsReport(actor: Actor, permission: Permission): boolean {
  const global = getGlobalPermissions(actor);
  return (
    global.has('reports:view') &&
    global.has(permission) &&
    getStaffPermissionsInCompanies(actor).has('requests:view-internal')
  );
}

/**
 * Checks that a reader gets the hours report or its files, while logging
 * time is on.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param permission - `hours:view` to read the report, `hours:manage` for its files.
 * @returns The settings of the hours.
 * @throws {ServiceError} `forbidden` without the permissions, `not_found` while logging time
 *   is off.
 */
export async function assertReportReader(
  ctx: ServiceContext,
  actor: Actor,
  permission: Permission,
): Promise<HoursSettings> {
  const global = getGlobalPermissions(actor);
  assertPermission(global, 'reports:view');
  assertPermission(global, permission);
  // The report holds time a company doesn't see: for those who read the staff's details of it.
  assertPermission(getStaffPermissionsInCompanies(actor), 'requests:view-internal');
  const settings = await readHoursSettings(ctx.db);
  if (!settings.enabled) {
    throw notFoundError();
  }
  return settings;
}

/**
 * Whether the Hours tab of Reports shows to a reader: while logging time is
 * on, for those who get the report.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @returns Whether it shows.
 */
export async function showsHoursReport(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  return readsReport(actor, 'hours:view') && (await readHoursSettings(ctx.db)).enabled;
}

/**
 * Whether the hours report has anything in it for a reader who gets it
 * ({@link showsHoursReport}): logged time or a company's bundle, removed ones
 * left out as the report does. Time outlives its deleted request (decision
 * 0099), and a bundle may come before a company's first request.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @returns Whether there is something; `false` for someone who doesn't get the report.
 */
export async function hasHoursToReport(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  if (!(await showsHoursReport(ctx, actor))) {
    return false;
  }
  const [bundle] = await ctx.db
    .select({ id: hoursBundle.id })
    .from(hoursBundle)
    .where(isNull(hoursBundle.removedAt))
    .limit(1);
  if (bundle) {
    return true;
  }
  const [time] = await ctx.db
    .select({ id: requestTime.id })
    .from(requestTime)
    .where(isNull(requestTime.removedAt))
    .limit(1);
  return time !== undefined;
}

/**
 * Reads the default time zone and today in it, which the report's months
 * and the balances follow.
 *
 * @param ctx - Service context.
 * @returns The zone and today, `YYYY-MM-DD`.
 */
export async function reportToday(
  ctx: ServiceContext,
): Promise<{ timeZone: string; today: string }> {
  const { 'staff.default_time_zone': timeZone } = await readSettings(ctx.db, [
    'staff.default_time_zone',
  ]);
  return { timeZone, today: todayIn(timeZone) };
}

/**
 * Reads companies by ID, in the order of their names ignoring case (then
 * IDs), which the report's tables sort by.
 *
 * @param ctx - Service context.
 * @param ids - The companies' IDs.
 * @returns The companies, by name.
 */
async function readCompanies(ctx: ServiceContext, ids: string[]): Promise<ReportCompany[]> {
  if (ids.length === 0) {
    return [];
  }
  const rows = await ctx.db
    .select({
      id: company.id,
      name: company.name,
      slug: company.slug,
      deactivatedAt: company.deactivatedAt,
    })
    .from(company)
    .where(inArray(company.id, ids))
    .orderBy(asc(textOrder(company.name)), asc(company.id));
  return rows.map(({ deactivatedAt, ...row }) => ({ ...row, deactivated: deactivatedAt !== null }));
}

/**
 * An empty row.
 *
 * @returns Nothing reserved or logged.
 */
const emptyRow = (): HoursRow => ({ reserved: 0, logged: 0, counted: 0, notCounted: 0 });

/**
 * Adds logged time to a row.
 *
 * @param into - The row, which it changes.
 * @param time - The time: all of it logged, some of it counted.
 * @param time.logged - The minutes logged.
 * @param time.counted - The minutes of it that count.
 * @returns The row.
 */
function addTime(into: HoursRow, time: { logged: number; counted: number }): HoursRow {
  Object.assign(into, {
    logged: into.logged + time.logged,
    counted: into.counted + time.counted,
    notCounted: into.notCounted + time.logged - time.counted,
  });
  return into;
}

/**
 * Sorts rows the way a table asks, by their companies' places in the order of names.
 *
 * @param rows - The rows.
 * @param rank - Each company's place in the order of names.
 * @param dir - The direction.
 * @returns The rows, sorted.
 */
function byName<T extends { id: string }>(
  rows: T[],
  rank: Map<string, number>,
  dir: 'asc' | 'desc',
): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  return rows.toSorted((a, b) => sign * ((rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)));
}

/**
 * Loads the hours report: the months, the companies of the period (every
 * month of the report, or the one asked for) and the balances, each table
 * sorted and paged as asked.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs `reports:view` and `hours:view`, as the staff.
 * @param options - What to show.
 * @param options.month - One month of the report for the companies (`YYYY-MM`); another counts
 *   as none.
 * @param options.companies - The companies table's sort and page.
 * @param options.balances - The balances table's sort and page.
 * @returns The report.
 * @throws {ServiceError} `forbidden`, `not_found` while logging time is off.
 */
export async function getHoursReport(
  ctx: ServiceContext,
  actor: Actor,
  options: {
    month?: string | null;
    companies?: Partial<TableState<HoursCompanySort>>;
    balances?: Partial<TableState<HoursBalanceSort>>;
  } = {},
): Promise<HoursReport> {
  const settings = await assertReportReader(ctx, actor, 'hours:view');
  const { timeZone, today } = await reportToday(ctx);
  const whole = reportPeriod(today);
  const period = reportPeriod(today, options.month);
  const ofCompaniesWithBundles = inArray(
    companyOfTime,
    ctx.db
      .selectDistinct({ id: hoursBundle.companyId })
      .from(hoursBundle)
      .where(isNull(hoursBundle.removedAt)),
  );
  const [time, reserved, bundles, usage] = await Promise.all([
    ctx.db
      .select({
        companyId: companyOfTime,
        month: sql<string>`to_char(${requestTime.workedOn}, 'YYYY-MM')`,
        // Time without a company that was a company's: its company was deleted for good.
        ofDeletedCompany: sql<boolean>`coalesce(${requestTime.deletedFrom} = 'company' and ${requestTime.companyId} is null, false)`,
        logged: sql<number>`sum(${requestTime.roundedMinutes})::int`.mapWith(Number),
        counted:
          sql<number>`coalesce(sum(${requestTime.roundedMinutes}) filter (where ${requestTime.counts}), 0)::int`.mapWith(
            Number,
          ),
      })
      .from(requestTime)
      .leftJoin(request, eq(request.id, requestTime.requestId))
      .where(
        and(
          isNull(requestTime.removedAt),
          gte(requestTime.workedOn, whole.from),
          lt(requestTime.workedOn, whole.until),
        ),
      )
      .groupBy(sql`1, 2, 3`),
    ctx.db
      .select({
        companyId: hoursBundle.companyId,
        month: sql<string>`to_char(${hoursBundle.startsOn}, 'YYYY-MM')`,
        minutes: sql<number>`sum(${hoursBundle.minutes})::int`.mapWith(Number),
      })
      .from(hoursBundle)
      .where(
        and(
          isNull(hoursBundle.removedAt),
          gte(hoursBundle.startsOn, whole.from),
          lt(hoursBundle.startsOn, whole.until),
        ),
      )
      .groupBy(sql`1, 2`),
    ctx.db
      .select({
        id: hoursBundle.id,
        companyId: hoursBundle.companyId,
        minutes: hoursBundle.minutes,
        startsOn: hoursBundle.startsOn,
        endsOn: hoursBundle.endsOn,
      })
      .from(hoursBundle)
      .where(isNull(hoursBundle.removedAt)),
    ctx.db
      .select({
        companyId: companyOfTime,
        day: requestTime.workedOn,
        minutes: sql<number>`sum(${requestTime.roundedMinutes})::int`.mapWith(Number),
      })
      .from(requestTime)
      .leftJoin(request, eq(request.id, requestTime.requestId))
      .where(
        and(eq(requestTime.counts, true), isNull(requestTime.removedAt), ofCompaniesWithBundles),
      )
      .groupBy(companyOfTime, requestTime.workedOn)
      .orderBy(asc(requestTime.workedOn)),
  ]);

  // Per month, across every company and internal request.
  const months = new Map(reportMonths(today).map((month) => [month, emptyRow()]));
  time.forEach((row) => {
    const month = months.get(row.month);
    if (month) {
      addTime(month, row);
    }
  });
  reserved.forEach((row) => {
    const month = months.get(row.month);
    if (month) {
      month.reserved += row.minutes;
    }
  });

  // Per company, in the period; the time on internal requests apart, and that of deleted companies.
  /**
   * Whether a row of a month falls in the period.
   *
   * @param row - The row.
   * @param row.month - Its month, `YYYY-MM`.
   * @returns Whether it does.
   */
  const inPeriod = ({ month }: { month: string }) =>
    period.month === null || month === period.month;
  const periodTime = time.filter(inPeriod);
  const internalTime = periodTime.filter(
    ({ companyId, ofDeletedCompany }) => companyId === null && !ofDeletedCompany,
  );
  const internal = internalTime.length === 0 ? null : internalTime.reduce(addTime, emptyRow());
  const deletedTime = periodTime.filter(({ ofDeletedCompany }) => ofDeletedCompany);
  const deletedCompanies =
    deletedTime.length === 0 ? null : deletedTime.reduce(addTime, emptyRow());
  const perCompany = new Map<string, HoursRow>();
  periodTime.forEach((row) => {
    if (row.companyId !== null) {
      perCompany.set(row.companyId, addTime(perCompany.get(row.companyId) ?? emptyRow(), row));
    }
  });
  reserved.filter(inPeriod).forEach((row) => {
    const into = perCompany.get(row.companyId) ?? emptyRow();
    into.reserved += row.minutes;
    perCompany.set(row.companyId, into);
  });

  // What each company with a bundle has left today.
  const bundlesOf = Map.groupBy(bundles, ({ companyId }) => companyId);
  const usageOf = Map.groupBy(usage, ({ companyId }) => companyId ?? '');
  const companies = await readCompanies(ctx, [
    ...new Set([...perCompany.keys(), ...bundlesOf.keys()]),
  ]);
  const rank = new Map(companies.map(({ id }, index) => [id, index]));
  const balanceRows = companies.flatMap((named): HoursBalanceRow[] => {
    const terms: BundleTerms[] | undefined = bundlesOf.get(named.id);
    if (!terms) {
      return [];
    }
    const days: DayUsage[] = (usageOf.get(named.id) ?? []).map(({ day, minutes }) => ({
      day,
      minutes,
    }));
    const balance = hoursBalance(terms, days, today);
    return [
      {
        ...named,
        started: balance.started,
        left: balance.left,
        upcoming: balance.upcoming,
        level: hoursLevel(balance, settings.lowMinutes),
      },
    ];
  });

  const companiesState = resolveTableState(HOURS_COMPANIES_TABLE, options.companies ?? {});
  const balancesState = resolveTableState(HOURS_BALANCES_TABLE, options.balances ?? {});
  const companyRows = companies.flatMap((named) => {
    const row = perCompany.get(named.id);
    return row ? [{ ...named, ...row }] : [];
  });
  const sign = balancesState.dir === 'asc' ? 1 : -1;
  const sortedBalances =
    balancesState.sort === 'left'
      ? balanceRows.toSorted(
          (a, b) =>
            // Companies whose bundles haven't started have no balance: last either way.
            Number(b.started) - Number(a.started) ||
            sign * (a.left - b.left) ||
            (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0),
        )
      : byName(balanceRows, rank, balancesState.dir);

  return {
    timeZone,
    lowMinutes: settings.lowMinutes,
    months: [...months].map(([month, row]) => ({ month, ...row })),
    period,
    companies: slicePage(byName(companyRows, rank, companiesState.dir), companiesState),
    internal,
    deletedCompanies,
    balances: slicePage(sortedBalances, balancesState),
    mayExport: readsReport(actor, 'hours:manage'),
  };
}
