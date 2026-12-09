/**
 * @file The time logged on a request as its page shows it in the Time card
 * (decision 0066): the entries that weren't removed, newest day first, with
 * how much there is in all and how much of it counts. Part of reading one
 * request (`getRequest` in `detail.ts`), only for the staff (readers with
 * `requests:view-internal`) while logging time is turned on: someone at the
 * company sees none of it yet.
 */
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { DatabaseOrTransaction } from '@/db';
import { requestTime, requestType, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import type { TimeRounding } from '@/lib/hours';
import { mayLogTime, mayLogTimeForOthers, timeCountsByDefault } from '@/lib/requests';

import type { HoursSettings } from '../hours';
import { type RequestPerson, requestPerson } from './access';
import type { PageReader } from './detail-reader';

/** The staff member who worked the time, joined for their name. */
const worker = alias(user, 'time_worker');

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
  /** What was done. */
  description: string;
}

/** The time on a request, as its Time card shows it. */
export interface RequestTimeView {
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
}

/**
 * Loads a request's logged time: the entries, their totals and whether its
 * type's time counts.
 *
 * @param db - The database.
 * @param requestId - The request.
 * @param typeKey - Its type's key.
 * @returns The rows.
 */
export async function loadTimeRows(db: DatabaseOrTransaction, requestId: string, typeKey: string) {
  const current = and(eq(requestTime.requestId, requestId), isNull(requestTime.removedAt));
  const [entries, totals, types] = await Promise.all([
    db
      .select({
        id: requestTime.id,
        day: requestTime.workedOn,
        minutes: requestTime.minutes,
        roundedMinutes: requestTime.roundedMinutes,
        rounding: requestTime.rounding,
        counts: requestTime.counts,
        description: requestTime.description,
        worker: { id: worker.id, name: worker.name },
      })
      .from(requestTime)
      .leftJoin(worker, eq(worker.id, requestTime.userId))
      .where(current)
      .orderBy(desc(requestTime.workedOn), desc(requestTime.id))
      .limit(TIME_ENTRIES_SHOWN),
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
    totals: firstRow(totals, 'the logged time totals'),
    typeTimeCounts: types[0]?.timeCounts ?? true,
  };
}

/** A request's logged time, as {@link loadTimeRows} loads it. */
export type TimeRows = Awaited<ReturnType<typeof loadTimeRows>>;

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
  },
): RequestTimeView {
  const { reader, place, deactivated, hours, timeZone, pictures } = context;
  const mayLog = mayLogTime(reader.permissions) && !deactivated;
  return {
    entries: rows.entries.map(({ worker: person, ...entry }) => ({
      ...entry,
      worker: requestPerson(person ?? { id: null, name: null }, 'staff', reader.actor, pictures),
    })),
    count: rows.totals.count,
    totalMinutes: rows.totals.total,
    countedMinutes: rows.totals.counted,
    mayLog,
    mayLogForOthers: mayLog && mayLogTimeForOthers(reader.permissions),
    countsByDefault: timeCountsByDefault(place, rows.typeTimeCounts),
    mayCount: place === 'company',
    rounding: hours.rounding,
    dayZone: timeZone,
  };
}
