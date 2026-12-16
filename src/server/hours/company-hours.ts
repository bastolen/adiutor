/**
 * @file What the staff and the company's Admins read of a company's reserved
 * hours (decisions 0068 and 0069): whether its Hours tab shows, its balance,
 * its bundles with what's used and left of each and how each changed, the
 * hours reserved and the time per month, and the time logged on its
 * requests. The balance is worked out from the
 * bundles and the counted time (`hoursBalance` in `src/lib/hours`), never
 * stored. Only while logging time is on, and only for readers with
 * `hours:view`. The staff (readers with `requests:view-internal`) read it
 * all; the company's Admins read it once the company has a bundle, without
 * removed bundles, notes or changes, and only the time the company sees
 * (`seenByCompany`). Nothing here imports the requests' services.
 */
import { and, asc, desc, eq, gt, gte, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Database, DatabaseOrTransaction } from '@/db';
import { hoursBundle, hoursBundleVersion, request, requestTime, user } from '@/db/schema';
import { todayIn } from '@/lib/calendar';
import {
  type BundleChange,
  type BundleTerms,
  type BundleUse,
  type DayEntries,
  type DayUsage,
  type HoursBalance,
  hoursBalance,
  type HoursLevel,
  hoursLevel,
  reportMonths,
  reportPeriod,
} from '@/lib/hours';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { COMPANY_TIME_TABLE, type CompanyTimeSort } from '@/lib/tables/tables';

import { assertPermission, type CompanyAccess, getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { orderTerms, paginate } from '../pagination';
import getRequestPrefix from '../people/request-prefix';
import { readSettings } from '../settings';
import type { BundleValues } from './bundles';
import { seenByCompany } from './company-time';
import { readHoursSettings } from './settings';

/** A version of a bundle, as its "Changed" mark lists them. */
export interface BundleVersionView extends BundleValues {
  /** Its version number. */
  version: number;
  /** What made it. */
  change: BundleChange;
  /** Who made it, or `null` once their account is gone. */
  by: string | null;
  /** When. */
  at: Date;
}

/**
 * A bundle on the Hours tab; its note and version only for the staff (`null`
 * for the company's Admins).
 */
export interface BundleView extends BundleValues {
  /** Its ID. */
  id: string;
  /**
   * Its version, which a change or removal sends back; `null` for the
   * company's Admins, who never learn how often a bundle changed.
   */
  version: number | null;
  /** When it was removed, or `null`. */
  removedAt: Date | null;
  /** What's used and left of it today; `null` for a removed bundle, which counts for nothing. */
  use: BundleUse | null;
  /** How it was added and each change since, newest first, once it has changed; for the staff. */
  versions?: BundleVersionView[];
}

/**
 * One month on a company's Hours tab, in minutes. Bundles count in the month
 * of their first day, time in the month it was worked, as it's rounded;
 * removed bundles and removed time count for nothing.
 */
export interface CompanyHoursMonth {
  /** The month, `YYYY-MM`. */
  month: string;
  /** The hours of the bundles whose first day falls in it. */
  reserved: number;
  /**
   * The time worked in it that counts; for the company's Admins only the
   * time the company sees (`seenByCompany`), so none before its first bundle
   * starts.
   */
  counted: number;
  /** The time worked in it that doesn't count, for the staff; `null` for the company's Admins. */
  notCounted: number | null;
}

/** A company's reserved hours, as its Hours tab shows them to the staff or its Admins. */
export interface CompanyHoursView {
  /** Who reads them: the staff, or the company's Admins. */
  audience: 'staff' | 'company';
  /** Today in Adiutor's default time zone, which the days follow. */
  today: string;
  /** What reserved hours are low below, in minutes. */
  lowMinutes: number;
  /** The balance today, from the bundles that aren't removed. */
  balance: HoursBalance;
  /** How the balance stands against the low limit. */
  level: HoursLevel;
  /** Every bundle, the latest first day first: for the staff the removed ones too. */
  bundles: BundleView[];
  /** This month and the 11 before, this month first, by the days of Adiutor's default time zone. */
  months: CompanyHoursMonth[];
  /** Whether the reader adds, changes and removes bundles (`hours:manage`). */
  mayManage: boolean;
  /**
   * The counted time per day, for the bundle dialog to work out what the balance becomes; only for
   * readers who change bundles.
   */
  usage: DayUsage[] | null;
  /**
   * The entries per day the company would see once its reserved hours cover them, for the bundle
   * dialog to say how many a new first day shows it; only for readers who change bundles.
   */
  seenEntries: DayEntries[] | null;
}

/** What the Time card on a request says the company has left. */
export interface CompanyBalanceView {
  /** The minutes left, below zero when over. */
  left: number;
  /** How it stands against the low limit. */
  level: HoursLevel;
}

/** One entry of time on the Hours tab's list, as its reader sees it. */
export interface CompanyTimeRow {
  /** The entry's ID. */
  id: string;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The request's number. */
  requestNumber: number;
  /** The request's title. */
  requestTitle: string;
  /** Who worked it, or `null` once their account is gone. */
  worker: string | null;
  /**
   * The time it shows as, in minutes: what it counts as, rounded up; for the company's Admins, time
   * that doesn't count shows as typed.
   */
  minutes: number;
  /** The time as typed, in minutes, for the staff; `null` for the company's Admins. */
  typedMinutes: number | null;
  /** Whether it counts. */
  counts: boolean;
  /**
   * Whether it's shown to the company although it doesn't count, for the
   * staff; always `false` for the company's Admins, who see "Not counted".
   */
  shown: boolean;
  /** What was done. */
  description: string;
}

/**
 * Reads Adiutor's default time zone's today, which bundle days and logged
 * days follow.
 *
 * @param db - The database.
 * @returns Today, `YYYY-MM-DD`.
 */
export async function readToday(db: DatabaseOrTransaction): Promise<string> {
  const { 'staff.default_time_zone': timeZone } = await readSettings(db, [
    'staff.default_time_zone',
  ]);
  return todayIn(timeZone);
}

/**
 * Reads a company's counted time per day: the time on its requests that
 * counts and isn't removed, as it's rounded.
 *
 * @param db - The database.
 * @param companyId - The company's ID.
 * @returns The minutes per day, oldest first.
 */
export async function readUsage(db: DatabaseOrTransaction, companyId: string): Promise<DayUsage[]> {
  const rows = await db
    .select({
      day: requestTime.workedOn,
      minutes: sql<number>`sum(${requestTime.roundedMinutes})::int`.mapWith(Number),
    })
    .from(requestTime)
    .innerJoin(request, eq(request.id, requestTime.requestId))
    .where(
      and(
        eq(request.companyId, companyId),
        eq(requestTime.counts, true),
        isNull(requestTime.removedAt),
      ),
    )
    .groupBy(requestTime.workedOn)
    .orderBy(asc(requestTime.workedOn));
  return rows;
}

/**
 * Reads a company's bundles that aren't removed, as the balance needs them.
 *
 * @param db - The database.
 * @param companyId - The company's ID.
 * @returns The bundles.
 */
async function readBundleTerms(
  db: DatabaseOrTransaction,
  companyId: string,
): Promise<BundleTerms[]> {
  return db
    .select({
      id: hoursBundle.id,
      minutes: hoursBundle.minutes,
      startsOn: hoursBundle.startsOn,
      endsOn: hoursBundle.endsOn,
    })
    .from(hoursBundle)
    .where(and(eq(hoursBundle.companyId, companyId), isNull(hoursBundle.removedAt)));
}

/**
 * Reads the entries per day a company would see once its reserved hours
 * cover them: the time on its requests that counts or is shown to it, the
 * removed time left out.
 *
 * @param db - The database.
 * @param companyId - The company's ID.
 * @returns The entries per day, oldest first.
 */
async function readSeenEntries(
  db: DatabaseOrTransaction,
  companyId: string,
): Promise<DayEntries[]> {
  return db
    .select({
      day: requestTime.workedOn,
      entries: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(requestTime)
    .innerJoin(request, eq(request.id, requestTime.requestId))
    .where(
      and(
        eq(request.companyId, companyId),
        or(eq(requestTime.counts, true), eq(requestTime.shown, true)),
        isNull(requestTime.removedAt),
      ),
    )
    .groupBy(requestTime.workedOn)
    .orderBy(asc(requestTime.workedOn));
}

/**
 * Reads the time on a company's requests per month of a period: what counts
 * and what doesn't, as it's rounded, the removed time left out. The
 * company's Admins get only the time that counts and the company sees
 * (`seenByCompany`).
 *
 * @param db - The database.
 * @param companyId - The company's ID.
 * @param staff - Whether the reader reads it as the staff.
 * @param period - The days, from `from` to the day before `until`.
 * @param period.from - Its first day, `YYYY-MM-DD`.
 * @param period.until - The day after its last day, `YYYY-MM-DD`.
 * @returns The minutes per month (`YYYY-MM`) that has any.
 */
async function readMonthsTime(
  db: DatabaseOrTransaction,
  companyId: string,
  staff: boolean,
  period: { from: string; until: string },
): Promise<{ month: string; counted: number; notCounted: number }[]> {
  return db
    .select({
      month: sql<string>`to_char(${requestTime.workedOn}, 'YYYY-MM')`,
      counted:
        sql<number>`coalesce(sum(${requestTime.roundedMinutes}) filter (where ${requestTime.counts}), 0)::int`.mapWith(
          Number,
        ),
      notCounted:
        sql<number>`coalesce(sum(${requestTime.roundedMinutes}) filter (where not ${requestTime.counts}), 0)::int`.mapWith(
          Number,
        ),
    })
    .from(requestTime)
    .innerJoin(request, eq(request.id, requestTime.requestId))
    .where(
      and(
        eq(request.companyId, companyId),
        staff
          ? isNull(requestTime.removedAt)
          : and(seenByCompany(companyId), eq(requestTime.counts, true)),
        gte(requestTime.workedOn, period.from),
        lt(requestTime.workedOn, period.until),
      ),
    )
    .groupBy(sql`1`);
}

/**
 * Whether a company has a bundle that isn't removed.
 *
 * @param db - The database.
 * @param companyId - The company's ID.
 * @returns Whether it has one.
 */
async function hasBundle(db: DatabaseOrTransaction, companyId: string): Promise<boolean> {
  return (
    (await db.$count(
      hoursBundle,
      and(eq(hoursBundle.companyId, companyId), isNull(hoursBundle.removedAt)),
    )) > 0
  );
}

/**
 * Whether the company's Hours tab shows to a reader: while logging time is
 * on, for readers with `hours:view` in it; to the staff always, to the
 * company's Admins once it has a bundle that isn't removed.
 *
 * @param ctx - Service context.
 * @param access - The reader's access to the company.
 * @returns Whether it shows.
 */
export async function showsCompanyHours(
  ctx: ServiceContext,
  access: Pick<CompanyAccess, 'company' | 'permissions'>,
): Promise<boolean> {
  if (!access.permissions.has('hours:view') || !(await readHoursSettings(ctx.db)).enabled) {
    return false;
  }
  return access.permissions.has('requests:view-internal') || hasBundle(ctx.db, access.company.id);
}

/**
 * Checks that a reader may read the company's reserved hours, while logging
 * time is on: the staff always, the company's Admins once it has a bundle
 * that isn't removed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param company - The company's ID or URL name.
 * @returns Their access, the settings, and whether they read it as the staff.
 * @throws {ServiceError} `not_found` (a company they can't see, logging time is off, or someone
 *   at the company and it has no bundle), `forbidden`.
 */
async function hoursToRead(ctx: ServiceContext, actor: Actor, company: string) {
  const access = await getCompanyAccess(ctx.db, actor, company);
  assertPermission(access.permissions, 'hours:view');
  const settings = await readHoursSettings(ctx.db);
  if (!settings.enabled) {
    throw notFoundError();
  }
  const staff = access.permissions.has('requests:view-internal');
  if (!staff && !(await hasBundle(ctx.db, access.company.id))) {
    throw notFoundError();
  }
  return { access, settings, staff };
}

/**
 * Reads a company's reserved hours for its Hours tab: the balance, every
 * bundle with what's used and left of it and how it changed, the hours
 * reserved and the time of this month and the 11 before, and, for those who
 * change bundles, the counted time per day the bundle dialog works the
 * balance out from and the entries per day the company would see. The
 * company's Admins get the bundles that aren't removed, without their notes
 * and changes, and of the time per month only what counts and the company
 * sees.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `hours:view` in the company.
 * @param ref - The company.
 * @param ref.company - The company's ID or URL name.
 * @returns Its reserved hours.
 * @throws {ServiceError} `not_found`, `forbidden`.
 */
export async function getCompanyHours(
  ctx: ServiceContext,
  actor: Actor,
  ref: { company: string },
): Promise<CompanyHoursView> {
  const { access, settings, staff } = await hoursToRead(ctx, actor, ref.company);
  const companyId = access.company.id;
  const changer = alias(user, 'changer');
  const mayManage = access.permissions.has('hours:manage');
  const ofCompany = eq(hoursBundle.companyId, companyId);
  const today = await readToday(ctx.db);
  const period = reportPeriod(today);
  const [usage, bundles, versions, seenEntries, monthsTime] = await Promise.all([
    readUsage(ctx.db, companyId),
    ctx.db
      .select({
        id: hoursBundle.id,
        minutes: hoursBundle.minutes,
        startsOn: hoursBundle.startsOn,
        endsOn: hoursBundle.endsOn,
        reference: hoursBundle.reference,
        note: hoursBundle.note,
        version: hoursBundle.version,
        removedAt: hoursBundle.removedAt,
      })
      .from(hoursBundle)
      // The company's Admins see only the bundles that count.
      .where(staff ? ofCompany : and(ofCompany, isNull(hoursBundle.removedAt)))
      .orderBy(desc(hoursBundle.startsOn), desc(hoursBundle.id)),
    // How bundles were changed is for the staff, like the notes in it.
    staff
      ? ctx.db
          .select({
            bundleId: hoursBundleVersion.bundleId,
            version: hoursBundleVersion.version,
            change: hoursBundleVersion.change,
            minutes: hoursBundleVersion.minutes,
            startsOn: hoursBundleVersion.startsOn,
            endsOn: hoursBundleVersion.endsOn,
            reference: hoursBundleVersion.reference,
            note: hoursBundleVersion.note,
            by: changer.name,
            at: hoursBundleVersion.createdAt,
          })
          .from(hoursBundleVersion)
          .innerJoin(hoursBundle, eq(hoursBundle.id, hoursBundleVersion.bundleId))
          .leftJoin(changer, eq(changer.id, hoursBundleVersion.userId))
          .where(and(ofCompany, gt(hoursBundle.version, 1)))
          .orderBy(asc(hoursBundleVersion.bundleId), desc(hoursBundleVersion.version))
      : [],
    mayManage ? readSeenEntries(ctx.db, companyId) : null,
    readMonthsTime(ctx.db, companyId, staff, period),
  ]);
  const current = bundles.filter(({ removedAt }) => removedAt === null);
  const balance = hoursBalance(current, usage, today);
  const timeOf = new Map(monthsTime.map((row) => [row.month, row]));
  const reservedOf = new Map<string, number>();
  current.forEach(({ startsOn, minutes }) => {
    const month = startsOn.slice(0, 7);
    reservedOf.set(month, (reservedOf.get(month) ?? 0) + minutes);
  });
  const months = reportMonths(today).map((month): CompanyHoursMonth => {
    const time = timeOf.get(month);
    return {
      month,
      reserved: reservedOf.get(month) ?? 0,
      counted: time?.counted ?? 0,
      notCounted: staff ? (time?.notCounted ?? 0) : null,
    };
  });
  const uses = new Map(balance.bundles.map((use) => [use.id, use]));
  const versionsOf = Map.groupBy(versions, ({ bundleId }) => bundleId);
  return {
    audience: staff ? 'staff' : 'company',
    today,
    lowMinutes: settings.lowMinutes,
    balance,
    level: hoursLevel(balance, settings.lowMinutes),
    bundles: bundles.map((bundle) => {
      const changes = versionsOf.get(bundle.id);
      return {
        ...bundle,
        note: staff ? bundle.note : null,
        version: staff ? bundle.version : null,
        use: uses.get(bundle.id) ?? null,
        ...(changes && {
          versions: changes.map(({ bundleId: _bundleId, ...version }) => version),
        }),
      };
    }),
    months,
    mayManage,
    usage: mayManage ? usage : null,
    seenEntries,
  };
}

/**
 * Lists the time logged on a company's requests, the removed time left out,
 * for its Hours tab: one page of it, the latest day first. The company's
 * Admins get only the time the company sees (`seenByCompany`), without the
 * time as typed, and time that doesn't count as typed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `hours:view` in the company.
 * @param ref - The company.
 * @param ref.company - The company's ID or URL name.
 * @param options - The table's sort and page.
 * @returns The page of time, and the request numbers' prefix.
 * @throws {ServiceError} `not_found`, `forbidden`.
 */
export async function listCompanyTime(
  ctx: ServiceContext,
  actor: Actor,
  ref: { company: string },
  options: Partial<TableState<CompanyTimeSort>> = {},
): Promise<{ time: Paged<CompanyTimeRow>; prefix: string }> {
  const { access, staff } = await hoursToRead(ctx, actor, ref.company);
  const state = resolveTableState(COMPANY_TIME_TABLE, options);
  const ofCompany = and(
    eq(request.companyId, access.company.id),
    staff ? isNull(requestTime.removedAt) : seenByCompany(access.company.id),
  );
  const worker = alias(user, 'worker');
  const [time, prefix] = await Promise.all([
    paginate(
      state,
      () =>
        ctx.db
          .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
          .from(requestTime)
          .innerJoin(request, eq(request.id, requestTime.requestId))
          .where(ofCompany)
          .then((rows) => rows[0]?.count ?? 0),
      (limit, offset) =>
        ctx.db
          .select({
            id: requestTime.id,
            day: requestTime.workedOn,
            requestNumber: request.number,
            requestTitle: request.title,
            worker: worker.name,
            // Someone at the company sees time that doesn't count as it was typed.
            minutes: staff
              ? requestTime.roundedMinutes
              : sql<number>`case when ${requestTime.counts} then ${requestTime.roundedMinutes} else ${requestTime.minutes} end`.mapWith(
                  Number,
                ),
            typedMinutes: staff ? requestTime.minutes : sql<null>`null`,
            counts: requestTime.counts,
            shown: staff ? requestTime.shown : sql<boolean>`false`,
            description: requestTime.description,
          })
          .from(requestTime)
          .innerJoin(request, eq(request.id, requestTime.requestId))
          .leftJoin(worker, eq(worker.id, requestTime.userId))
          .where(ofCompany)
          .orderBy(...orderTerms(state.dir, requestTime.workedOn, requestTime.id))
          .limit(limit)
          .offset(offset),
    ),
    getRequestPrefix(ctx.db),
  ]);
  return { time, prefix };
}

/**
 * Reads what a company has left, for the Time card on one of its requests:
 * `null` while logging time is off or before it has a bundle. It checks no
 * one: the caller decides who reads it (`hours:view`).
 *
 * @param db - The database's pool, never a transaction: its reads run side by side.
 * @param companyId - The company's ID.
 * @returns What it has left, or `null`.
 */
export async function readCompanyBalance(
  db: Database,
  companyId: string,
): Promise<CompanyBalanceView | null> {
  const settings = await readHoursSettings(db);
  if (!settings.enabled) {
    return null;
  }
  const bundles = await readBundleTerms(db, companyId);
  if (bundles.length === 0) {
    return null;
  }
  const [usage, today] = await Promise.all([readUsage(db, companyId), readToday(db)]);
  const balance = hoursBalance(bundles, usage, today);
  return {
    left: balance.left,
    level: hoursLevel(balance, settings.lowMinutes),
  };
}
