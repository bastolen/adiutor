/**
 * @file The Requests report on the Requests tab of Reports: per month (this
 * month and the 11 before, in Adiutor's default time zone) the requests
 * raised, solved, cancelled and reopened, and how many were open at the
 * month's end; the same for each request type and each company over those
 * months or one of them, with the internal requests in a row of their own.
 * For every company and internal request, for one company, or for the
 * internal requests alone, and for every type or one.
 *
 * A request counts in the month it was raised, a change of status in the
 * month it was made (`request_entry`, kind `status`); solving or cancelling
 * is a change from an active status to done or cancelled, reopening one from
 * a closed status back to an active one, so a change between done and
 * cancelled counts for neither. Every request starts active, so the requests
 * open at a moment are those raised by then, minus the changes that closed
 * one by then, plus those that reopened one (`src/lib/reports`). A request
 * counts under its type as it is now. Each month and each row also has
 * its response and solution times, the medians `times.ts` reads.
 *
 * For the staff with `reports:view`. Nothing here is meant for a company:
 * internal requests are among the counts.
 */
import {
  and,
  type AnyColumn,
  asc,
  count,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  type SQL,
  sql,
} from 'drizzle-orm';

import { company, request, requestEntry, requestType } from '@/db/schema';
import { getGlobalPermissions } from '@/lib/authz/permissions';
import { todayIn } from '@/lib/calendar';
import { type ReportPeriod, reportMonths, reportPeriod } from '@/lib/hours';
import {
  addRequestCounts,
  countsNothing,
  emptyRequestCounts,
  monthTotals,
  NO_TIMES,
  periodTotals,
  type RequestCounts,
  type RequestTimes,
  type RequestTotals,
  timesAnything,
} from '@/lib/reports';
import { INTERNAL_CHOICE } from '@/lib/requests';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { REQUESTS_COMPANIES_TABLE, type RequestsCompanySort } from '@/lib/tables/tables';

import { assertPermission } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { slicePage, textOrder } from '../pagination';
import { readRatingsEnabled } from '../requests';
import { reportTimeZone } from '../slas';
import { CHANGES, type RequestChange } from './changes';
import { readRequestRatings, type RequestsRatings } from './ratings';
import { readRequestTimes } from './times';

/** A company as the report names it. */
export interface RequestsReportCompany {
  /** Its ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Its URL name, for the link to its requests. */
  slug: string;
  /** Whether it's deactivated. */
  deactivated: boolean;
}

/** The Requests report. */
export interface RequestsReport {
  /**
   * What it's narrowed to: every company and internal request (`null`), one
   * company, or the internal requests alone.
   */
  scope: { company: Omit<RequestsReportCompany, 'deactivated'> } | { internal: true } | null;
  /** The key of the request type it's narrowed to, or `null` for every type. */
  type: string | null;
  /** The default time zone, which its months are in. */
  timeZone: string;
  /** Each month (`YYYY-MM`), this month first, with its response and solution times. */
  months: ({ month: string } & RequestTotals & RequestTimes)[];
  /** The months the totals cover: every month of the report, or one. */
  period: ReportPeriod;
  /**
   * Each request type with anything counted or timed in the period or open at
   * its end, in their order.
   */
  types: ({ key: string; name: string } & RequestTotals & RequestTimes)[];
  /**
   * Each company with anything counted or timed in the period or open at its
   * end, one page of them; `null` while the report is narrowed to a company
   * or to the internal requests.
   */
  companies: Paged<RequestsReportCompany & RequestTotals & RequestTimes> | null;
  /**
   * The internal requests' totals and times in the period, or `null` when
   * there's nothing to count or the report is narrowed to a company. They
   * never have a first response: the staff raise them.
   */
  internal: (RequestTotals & RequestTimes) | null;
  /**
   * The ratings companies gave done requests in the report's months
   * (decision 0079), or `null` while ratings are off.
   */
  ratings: RequestsRatings | null;
}

/** The counts of each month, of one row of totals. */
type ByMonth = Map<string, RequestCounts>;

/** A request type's or a company's counts: each month's, and the requests open before them. */
interface GroupCounts {
  /** The requests open when the first month began. */
  openBefore: number;
  /** Each month's counts. */
  months: ByMonth;
}

/**
 * The group of counts under a key, made when there's none yet.
 *
 * @param groups - The groups.
 * @param key - The key: a type's key, or a company's ID (`null` for the internal requests).
 * @returns The group.
 */
function groupOf<K>(groups: Map<K, GroupCounts>, key: K): GroupCounts {
  const found = groups.get(key);
  if (found) {
    return found;
  }
  const made: GroupCounts = { openBefore: 0, months: new Map() };
  groups.set(key, made);
  return made;
}

/**
 * Adds counts to a month of a group.
 *
 * @param months - The group's months.
 * @param month - The month, `YYYY-MM`.
 * @param counts - The counts to add.
 */
function addToMonth(months: ByMonth, month: string, counts: RequestCounts): void {
  months.set(month, addRequestCounts(months.get(month) ?? emptyRequestCounts(), counts));
}

/**
 * The month a moment is in, in a zone, as `YYYY-MM`.
 *
 * @param moment - The moment's column.
 * @param zone - The zone.
 * @returns The month, in SQL.
 */
function monthIn(moment: AnyColumn, zone: string): SQL<string> {
  return sql<string>`to_char(${moment} at time zone ${zone}, 'YYYY-MM')`;
}

/**
 * Counts the status changes of one kind in a group, as SQL.
 *
 * @param change - Which changes.
 * @returns The count.
 */
function changes(change: RequestChange): SQL<number> {
  return sql<number>`count(*) filter (where ${CHANGES[change]})`.mapWith(Number);
}

/**
 * Finds what the report is narrowed to, from a company's URL name or
 * `INTERNAL_CHOICE`.
 *
 * @param ctx - Service context.
 * @param given - The company's URL name, `INTERNAL_CHOICE`, or none.
 * @returns The scope.
 * @throws {ServiceError} `not_found` for a URL name no company has.
 */
async function readScope(
  ctx: ServiceContext,
  given: string | null | undefined,
): Promise<RequestsReport['scope']> {
  if (!given) {
    return null;
  }
  if (given === INTERNAL_CHOICE) {
    return { internal: true };
  }
  const [found] = await ctx.db
    .select({ id: company.id, name: company.name, slug: company.slug })
    .from(company)
    .where(eq(company.slug, given));
  if (!found) {
    throw notFoundError();
  }
  return { company: found };
}

/**
 * Reads companies by ID, in the order of their names (then IDs), which the
 * companies' table sorts by.
 *
 * @param ctx - Service context.
 * @param ids - The companies' IDs.
 * @returns The companies, by name.
 */
async function readCompanies(ctx: ServiceContext, ids: string[]): Promise<RequestsReportCompany[]> {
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
    .orderBy(textOrder(company.name), asc(company.id));
  return rows.map(({ deactivatedAt, ...row }) => ({ ...row, deactivated: deactivatedAt !== null }));
}

/**
 * Whether a row of totals has anything to show.
 *
 * @param totals - Its counts.
 * @param times - Its response and solution times.
 * @returns `false` when nothing counted, nothing is open at the end and nothing was timed.
 */
const holdsAnything = (totals: RequestTotals, times: RequestTimes) =>
  !countsNothing(totals) || totals.openAtEnd !== 0 || timesAnything(times);

/**
 * Loads the Requests report: the months, and the totals of each type and
 * company over the period (every month of the report, or the one asked
 * for), the companies sorted and paged as asked.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs `reports:view`, as the staff.
 * @param options - What to show.
 * @param options.company - One company's URL name, `INTERNAL_CHOICE` for the internal requests,
 *   or none for every company and internal request.
 * @param options.type - One request type's key, or none for every type; a key no type has
 *   counts nothing.
 * @param options.month - One month of the report for the totals (`YYYY-MM`); another counts as
 *   none.
 * @param options.companies - The companies table's sort and page.
 * @returns The report.
 * @throws {ServiceError} `forbidden` without `reports:view`, `not_found` for a company that
 *   doesn't exist.
 */
export async function getRequestsReport(
  ctx: ServiceContext,
  actor: Actor,
  options: {
    company?: string | null;
    type?: string | null;
    month?: string | null;
    companies?: Partial<TableState<RequestsCompanySort>>;
  } = {},
): Promise<RequestsReport> {
  assertPermission(getGlobalPermissions(actor), 'reports:view');
  const scope = await readScope(ctx, options.company);
  const type = options.type || null;
  const timeZone = await reportTimeZone(ctx);
  const today = todayIn(timeZone);
  // Oldest first, to carry the requests open at each month's end into the next.
  const months = reportMonths(today).toReversed();
  const period = reportPeriod(today, options.month);
  const first = months[0] ?? today.slice(0, 7);
  // The first moment the report counts: the first month's first day, in the zone.
  const start = sql`(${`${first}-01`}::timestamp at time zone ${timeZone})`;
  let where: SQL | undefined;
  if (scope && 'internal' in scope) {
    where = isNull(request.companyId);
  } else if (scope) {
    where = eq(request.companyId, scope.company.id);
  }
  const narrowed = and(where, type ? eq(request.type, type) : undefined);

  const [raised, statusChanges, raisedBefore, changedBefore, typeRows, times] = await Promise.all([
    ctx.db
      .select({
        month: monthIn(request.createdAt, timeZone),
        type: request.type,
        companyId: request.companyId,
        total: count(),
      })
      .from(request)
      .where(and(gte(request.createdAt, start), narrowed))
      // By position: the month's expression holds the zone as a parameter of its own.
      .groupBy(sql`1, 2, 3`),
    ctx.db
      .select({
        month: monthIn(requestEntry.createdAt, timeZone),
        type: request.type,
        companyId: request.companyId,
        solved: changes('solved'),
        cancelled: changes('cancelled'),
        reopened: changes('reopened'),
      })
      .from(requestEntry)
      .innerJoin(request, eq(request.id, requestEntry.requestId))
      .where(and(eq(requestEntry.kind, 'status'), gte(requestEntry.createdAt, start), narrowed))
      .groupBy(sql`1, 2, 3`),
    ctx.db
      .select({ type: request.type, companyId: request.companyId, total: count() })
      .from(request)
      .where(and(lt(request.createdAt, start), narrowed))
      .groupBy(request.type, request.companyId),
    ctx.db
      .select({
        type: request.type,
        companyId: request.companyId,
        closed:
          sql<number>`count(*) filter (where ${CHANGES.solved} or ${CHANGES.cancelled})`.mapWith(
            Number,
          ),
        reopened: changes('reopened'),
      })
      .from(requestEntry)
      .innerJoin(request, eq(request.id, requestEntry.requestId))
      .where(and(eq(requestEntry.kind, 'status'), lt(requestEntry.createdAt, start), narrowed))
      .groupBy(request.type, request.companyId),
    ctx.db
      .select({ key: requestType.key, name: requestType.name })
      .from(requestType)
      .orderBy(asc(requestType.position), asc(requestType.key)),
    readRequestTimes(ctx, { narrowed, start, timeZone, periodMonth: period.month }),
  ]);
  const ratings = (await readRatingsEnabled(ctx.db))
    ? await readRequestRatings(ctx, {
        narrowed,
        start,
        timeZone,
        months: months.toReversed(),
        types: typeRows,
      })
    : null;

  // Every count, by month and in total; by type; by company (`null` for the internal requests).
  const all: GroupCounts = { openBefore: 0, months: new Map() };
  const byType = new Map<string, GroupCounts>();
  const byCompany = new Map<string | null, GroupCounts>();
  /**
   * Adds counts of a type and company to every group they're in.
   *
   * @param row - Whose counts they are.
   * @param row.type - The requests' type.
   * @param row.companyId - Their company, or `null` for internal requests.
   * @param add - Adds the counts to a group.
   */
  const addTo = (
    row: { type: string; companyId: string | null },
    add: (group: GroupCounts) => void,
  ) => {
    [all, groupOf(byType, row.type), groupOf(byCompany, row.companyId)].forEach(add);
  };
  const shown = new Set(months);
  raised.forEach((row) => {
    if (shown.has(row.month)) {
      addTo(row, (group) =>
        addToMonth(group.months, row.month, { ...emptyRequestCounts(), raised: row.total }),
      );
    }
  });
  statusChanges.forEach((row) => {
    if (shown.has(row.month)) {
      const { solved, cancelled, reopened } = row;
      addTo(row, (group) =>
        addToMonth(group.months, row.month, { raised: 0, solved, cancelled, reopened }),
      );
    }
  });
  raisedBefore.forEach((row) => {
    addTo(row, (group) => Object.assign(group, { openBefore: group.openBefore + row.total }));
  });
  changedBefore.forEach((row) => {
    addTo(row, (group) =>
      Object.assign(group, { openBefore: group.openBefore - row.closed + row.reopened }),
    );
  });
  /**
   * A group's totals over the period.
   *
   * @param group - The group, if it has counts.
   * @returns Its totals.
   */
  const totalsOf = (group: GroupCounts | undefined): RequestTotals =>
    periodTotals(group?.openBefore ?? 0, months, group?.months ?? new Map(), period.month);

  const types = typeRows.flatMap(({ key, name }) => {
    const totals = totalsOf(byType.get(key));
    const timed = times.types.get(key) ?? NO_TIMES;
    return holdsAnything(totals, timed) ? [{ key, name, ...totals, ...timed }] : [];
  });

  let companies: RequestsReport['companies'] = null;
  let internal: RequestsReport['internal'] = null;
  if (!scope || 'internal' in scope) {
    const internalTotals = totalsOf(byCompany.get(null));
    const internalTimes = times.companies.get(null) ?? NO_TIMES;
    internal = holdsAnything(internalTotals, internalTimes)
      ? { ...internalTotals, ...internalTimes }
      : null;
  }
  if (!scope) {
    const named = await readCompanies(
      ctx,
      [...new Set([...byCompany.keys(), ...times.companies.keys()])].filter(
        (id): id is string => id !== null,
      ),
    );
    const state = resolveTableState(REQUESTS_COMPANIES_TABLE, options.companies ?? {});
    const rows = named.flatMap((row) => {
      const totals = totalsOf(byCompany.get(row.id));
      const timed = times.companies.get(row.id) ?? NO_TIMES;
      return holdsAnything(totals, timed) ? [{ ...row, ...totals, ...timed }] : [];
    });
    companies = slicePage(state.dir === 'asc' ? rows : rows.toReversed(), state);
  }

  return {
    scope,
    type,
    timeZone,
    months: monthTotals(all.openBefore, months, all.months)
      .map((row) => ({ ...row, ...(times.months.get(row.month) ?? NO_TIMES) }))
      .toReversed(),
    period,
    types,
    companies,
    internal,
    ratings,
  };
}
