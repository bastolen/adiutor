/**
 * @file The time logged on a request as its page shows it in the Time card
 * (decisions 0066 and 0069), while logging time is turned on. Part of
 * reading one request (`getRequest` in `detail.ts`). The staff (readers with
 * `requests:view-internal`) get the entries that weren't removed, newest day
 * first, with how much there is in all and how much of it counts, each with
 * how it was logged and changed once it was changed, and whether the reader
 * may change it. Someone at the company gets only the time it sees
 * (`seenByCompany`): who worked it, the day, what it counts as (time that
 * doesn't count as it was typed), what was done, and how much counts; never
 * the time as typed of time that counts, the rounding or the changes.
 */
import { and, asc, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Database } from '@/db';
import { requestEntry, requestTime, requestTimeVersion, requestType, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import type { TimeRounding } from '@/lib/hours';
import {
  mayChangeTime,
  mayLogTime,
  mayLogTimeForOthers,
  timeCountsByDefault,
} from '@/lib/requests';

import { type CompanyBalanceView, type HoursSettings, seenByCompany } from '../hours';
import { type RequestPerson, requestPerson } from './access';
import {
  type PageReader,
  type SignedInAsMark,
  signedInAsMark,
  signedInAsStaff,
} from './detail-reader';

/** The staff member who worked the time, joined for their name. */
const worker = alias(user, 'time_worker');

/** The staff member who logged or changed a version of the time, joined for their name. */
const changer = alias(user, 'time_changer');

/**
 * The most entries the Time card loads: more than a request ever gets, so
 * the card shows them all; the totals count every entry all the same.
 */
export const TIME_ENTRIES_SHOWN = 500;

/** One entry of logged time, as the staff read it. */
export interface TimeEntryView {
  /** Its ID. */
  id: string;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** Who worked it, on the staff's side (without a name once their account is gone). */
  worker: RequestPerson;
  /** The time as typed, in minutes. */
  minutes: number;
  /** The time it counts as, rounded up, in minutes. */
  roundedMinutes: number;
  /** What it was rounded up to, in minutes. */
  rounding: number;
  /** Whether it counts. */
  counts: boolean;
  /** Whether it's shown to the company although it doesn't count. */
  shown: boolean;
  /** What was done. */
  description: string;
  /** Its version, which a change or removal sends back so a change made meanwhile isn't lost. */
  version: number;
  /** Whether the reader may correct and remove it (`mayChangeTime`, and logging is open to them). */
  mayChange: boolean;
  /**
   * How it was logged and each change since, newest first, the time as it is now among them; left
   * out for time that was never changed.
   */
  versions?: TimeVersionView[];
}

/** Logged time as one change left it: as it was logged, or as someone changed it. */
export interface TimeVersionView {
  /** Whether it was logged so, or changed to it. */
  change: 'logged' | 'changed';
  /** Who logged or changed it (without a name once their account is gone). */
  by: RequestPerson;
  /** That they did it while signed in as `by`, for the readers who may know. */
  signedInAs?: SignedInAsMark;
  /** When. */
  at: Date;
  /** The day it was worked then, `YYYY-MM-DD`. */
  day: string;
  /** Who worked it then. */
  worker: RequestPerson;
  /** The time as typed, in minutes. */
  minutes: number;
  /** The time it counted as, rounded up, in minutes. */
  roundedMinutes: number;
  /** Whether it counted. */
  counts: boolean;
  /** Whether it was shown to the company although it didn't count. */
  shown: boolean;
  /** What was done. */
  description: string;
}

/** The time on a request, as its Time card shows it to the staff. */
export interface RequestTimeView {
  /** Who it's for: the staff. */
  audience: 'staff';
  /** The entries, newest day first, at most {@link TIME_ENTRIES_SHOWN}. */
  entries: TimeEntryView[];
  /** How many entries there are in all. */
  count: number;
  /** All of it, rounded, in minutes. */
  totalMinutes: number;
  /** What of it counts, rounded, in minutes. */
  countedMinutes: number;
  /** Whether the reader may log time here (`mayLogTime`, and the company isn't deactivated). */
  mayLog: boolean;
  /** Whether they may log it for a colleague too (`mayLogTimeForOthers`). */
  mayLogForOthers: boolean;
  /** Whether new time counts unless whoever logs it says otherwise (`timeCountsByDefault`). */
  countsByDefault: boolean;
  /** Whether time here can count at all: never on an internal request. */
  mayCount: boolean;
  /** What new time is rounded up to, in minutes. */
  rounding: TimeRounding;
  /**
   * Adiutor's default time zone, which the days of logged time follow: the dialog works out today
   * in it when it opens, the latest day time can be logged for.
   */
  dayZone: string;
  /**
   * What the request's company has left of its reserved hours (decision 0068), for readers with
   * `hours:view` once it has a bundle; `null` otherwise, and on an internal request.
   */
  balance: CompanyBalanceView | null;
}

/** One entry of logged time, as someone at the company reads it. */
export interface CompanyTimeEntryView {
  /** Its ID. */
  id: string;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** Who worked it, on the staff's side (without a name once their account is gone). */
  worker: RequestPerson;
  /** The time it shows as, in minutes: what it counts as, or as typed when it doesn't count. */
  minutes: number;
  /** Whether it counts. */
  counts: boolean;
  /** What was done. */
  description: string;
}

/** The time on a request, as its Time card shows it to someone at the company. */
export interface CompanyTimeView {
  /** Who it's for: someone at the company. */
  audience: 'company';
  /** The entries the company sees, newest day first, at most {@link TIME_ENTRIES_SHOWN}. */
  entries: CompanyTimeEntryView[];
  /** How many entries it sees in all. */
  count: number;
  /** What of it counts, in minutes: what's taken off the company's reserved hours. */
  countedMinutes: number;
}

/**
 * Loads a request's logged time: the entries, their totals, the versions of
 * those that were changed, and whether its type's time counts.
 *
 * @param db - The database's pool, never a transaction: its reads run side by side.
 * @param requestId - The request.
 * @param typeKey - Its type's key.
 * @param only - One entry's ID: the entries are that one only (the totals stay the request's).
 * @returns The rows.
 */
export async function loadTimeRows(
  db: Database,
  requestId: string,
  typeKey: string,
  only?: string,
) {
  const current = and(eq(requestTime.requestId, requestId), isNull(requestTime.removedAt));
  const shown = only === undefined ? current : and(current, eq(requestTime.id, only));
  const [entries, versions, totals, types] = await Promise.all([
    db
      .select({
        id: requestTime.id,
        day: requestTime.workedOn,
        minutes: requestTime.minutes,
        roundedMinutes: requestTime.roundedMinutes,
        rounding: requestTime.rounding,
        counts: requestTime.counts,
        shown: requestTime.shown,
        description: requestTime.description,
        version: requestTime.version,
        worker: { id: worker.id, name: worker.name },
      })
      .from(requestTime)
      .leftJoin(worker, eq(worker.id, requestTime.userId))
      .where(shown)
      .orderBy(desc(requestTime.workedOn), desc(requestTime.id))
      .limit(TIME_ENTRIES_SHOWN),
    // Each version is tied to its line in the history, which says who made it, when and how.
    db
      .select({
        timeId: requestTimeVersion.timeId,
        change: requestEntry.toValue,
        at: requestEntry.createdAt,
        signedInAs: requestEntry.signedInAs,
        staff: { name: signedInAsStaff.name },
        by: { id: changer.id, name: changer.name },
        day: requestTimeVersion.workedOn,
        worker: { id: worker.id, name: worker.name },
        minutes: requestTimeVersion.minutes,
        roundedMinutes: requestTimeVersion.roundedMinutes,
        counts: requestTimeVersion.counts,
        shown: requestTimeVersion.shown,
        description: requestTimeVersion.description,
      })
      .from(requestTimeVersion)
      .innerJoin(requestTime, eq(requestTime.id, requestTimeVersion.timeId))
      .innerJoin(requestEntry, eq(requestEntry.id, requestTimeVersion.entryId))
      .leftJoin(changer, eq(changer.id, requestEntry.authorId))
      .leftJoin(signedInAsStaff, eq(signedInAsStaff.id, requestEntry.signedInAsStaffId))
      .leftJoin(worker, eq(worker.id, requestTimeVersion.userId))
      .where(and(shown, gt(requestTime.version, 1)))
      .orderBy(asc(requestTimeVersion.timeId), desc(requestTimeVersion.version)),
    db
      .select({
        count: sql<number>`count(*)::int`,
        total: sql<number>`coalesce(sum(${requestTime.roundedMinutes}), 0)::int`,
        counted: sql<number>`coalesce(sum(${requestTime.roundedMinutes}) filter (where ${requestTime.counts}), 0)::int`,
      })
      .from(requestTime)
      .where(current),
    db
      .select({ timeCounts: requestType.timeCounts })
      .from(requestType)
      .where(eq(requestType.key, typeKey)),
  ]);
  return {
    entries,
    versions,
    totals: firstRow(totals, 'the logged time totals'),
    typeTimeCounts: types[0]?.timeCounts ?? true,
  };
}

/** A request's logged time, as {@link loadTimeRows} loads it. */
export type TimeRows = Awaited<ReturnType<typeof loadTimeRows>>;

/**
 * Loads the time logged on a request that its company sees
 * (`seenByCompany`): the entries, and how many there are and how much of
 * them counts.
 *
 * @param db - The database's pool, never a transaction: its reads run side by side.
 * @param requestId - The request.
 * @param companyId - Its company.
 * @param only - One entry's ID: the entries are that one only (the totals stay the request's).
 * @returns The rows.
 */
export async function loadCompanyTimeRows(
  db: Database,
  requestId: string,
  companyId: string,
  only?: string,
) {
  const seen = and(eq(requestTime.requestId, requestId), seenByCompany(companyId));
  const shown = only === undefined ? seen : and(seen, eq(requestTime.id, only));
  const [entries, totals] = await Promise.all([
    db
      .select({
        id: requestTime.id,
        day: requestTime.workedOn,
        // Time that doesn't count shows as it was typed: its rounding is the staff's business.
        minutes:
          sql<number>`case when ${requestTime.counts} then ${requestTime.roundedMinutes} else ${requestTime.minutes} end`.mapWith(
            Number,
          ),
        counts: requestTime.counts,
        description: requestTime.description,
        worker: { id: worker.id, name: worker.name },
      })
      .from(requestTime)
      .leftJoin(worker, eq(worker.id, requestTime.userId))
      .where(shown)
      .orderBy(desc(requestTime.workedOn), desc(requestTime.id))
      .limit(TIME_ENTRIES_SHOWN),
    db
      .select({
        count: sql<number>`count(*)::int`,
        counted: sql<number>`coalesce(sum(${requestTime.roundedMinutes}) filter (where ${requestTime.counts}), 0)::int`,
      })
      .from(requestTime)
      .where(seen),
  ]);
  return { entries, totals: firstRow(totals, 'the time the company sees') };
}

/** The time a company sees on a request, as {@link loadCompanyTimeRows} loads it. */
export type CompanyTimeRows = Awaited<ReturnType<typeof loadCompanyTimeRows>>;

/**
 * The time on a request as someone at the company sees it in the Time card.
 *
 * @param rows - The time, as {@link loadCompanyTimeRows} loaded it.
 * @param context - What else it needs.
 * @param context.reader - Who reads it.
 * @param context.pictures - The pictures of the people the page names.
 * @returns The view.
 */
export function companyTimeView(
  rows: CompanyTimeRows,
  context: { reader: PageReader; pictures: ReadonlyMap<string, string | null> },
): CompanyTimeView {
  return {
    audience: 'company',
    entries: rows.entries.map(({ worker: person, ...entry }) => ({
      ...entry,
      worker: requestPerson(
        person ?? { id: null, name: null },
        'staff',
        context.reader.actor,
        context.pictures,
      ),
    })),
    count: rows.totals.count,
    countedMinutes: rows.totals.counted,
  };
}

/**
 * The time on a request as its reader sees it in the Time card.
 *
 * @param rows - The time, as {@link loadTimeRows} loaded it.
 * @param context - What else it needs.
 * @param context.reader - Who reads it.
 * @param context.place - Whether the request is in a company or internal.
 * @param context.deactivated - Whether its company is deactivated: its time can only be read.
 * @param context.hours - The settings of logged time.
 * @param context.timeZone - Adiutor's default time zone, which days follow.
 * @param context.pictures - The pictures of the people the page names.
 * @param context.balance - What the company has left, for readers who may know.
 * @returns The view.
 */
export function timeView(
  rows: TimeRows,
  context: {
    reader: PageReader;
    place: 'company' | 'internal';
    deactivated: boolean;
    hours: HoursSettings;
    timeZone: string;
    pictures: ReadonlyMap<string, string | null>;
    balance: CompanyBalanceView | null;
  },
): RequestTimeView {
  const { reader, place, deactivated, hours, timeZone, pictures, balance } = context;
  const mayLog = mayLogTime(reader.permissions) && !deactivated;
  /**
   * A staff member as the reader sees them.
   *
   * @param person - Their ID and name, or `null` once their account is gone.
   * @returns Them, for the page.
   */
  const staffPerson = (person: { id: string; name: string | null } | null) =>
    requestPerson(person ?? { id: null, name: null }, 'staff', reader.actor, pictures);
  const versions = Map.groupBy(rows.versions, ({ timeId }) => timeId);
  return {
    audience: 'staff',
    entries: rows.entries.map(({ worker: person, ...entry }) => {
      const changes = versions.get(entry.id);
      return {
        ...entry,
        worker: staffPerson(person),
        mayChange: mayLog && mayChangeTime(reader.permissions, person?.id === reader.actor.id),
        ...(changes && {
          versions: changes.map(
            ({ timeId, change, by, signedInAs, staff, worker: who, ...version }) => {
              const mark = signedInAsMark(reader, { signedInAs, staff }, by?.id);
              return {
                ...version,
                // Only the first version is the one logged; every later one is a change.
                change: change === 'logged' ? ('logged' as const) : ('changed' as const),
                by: staffPerson(by),
                ...(mark && { signedInAs: mark }),
                worker: staffPerson(who),
              };
            },
          ),
        }),
      };
    }),
    count: rows.totals.count,
    totalMinutes: rows.totals.total,
    countedMinutes: rows.totals.counted,
    mayLog,
    mayLogForOthers: mayLog && mayLogTimeForOthers(reader.permissions),
    countsByDefault: timeCountsByDefault(place, rows.typeTimeCounts),
    mayCount: place === 'company',
    rounding: hours.rounding,
    dayZone: timeZone,
    balance,
  };
}
