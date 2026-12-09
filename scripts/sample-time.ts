/**
 * @file Sample logged time for local development (decision 0066), so a
 * request's Time card and its history have something to show: time by Sam
 * Support and Morgan Manager on a few sample requests, rounded up to a
 * quarter of an hour, one entry that doesn't count and one on an internal
 * request, which never counts. Used by `scripts/seed-dev.ts`, after the
 * sample requests (`scripts/sample-requests.ts`) are stored. Each entry is
 * stored as `logTime` (`src/server/requests/time.ts`) would have: the time,
 * a `time` entry in the request's history and its first version. Each was
 * logged after its request's last sample entry (for a day worked earlier),
 * since the history is read in ID order and the sample requests' entries got
 * their IDs as they were stored, before these.
 */
import { inArray } from 'drizzle-orm';

import type { DatabaseTransaction } from '../src/db';
import * as schema from '../src/db/schema';
import { todayIn } from '../src/lib/calendar';
import { firstRow } from '../src/lib/defined';
import { roundUpMinutes, type TimeRounding } from '../src/lib/hours';

/** A day in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/** The rounding the seed turns on: a quarter of an hour, so some entries show the time as typed. */
export const SAMPLE_TIME_ROUNDING: TimeRounding = 15;

/** The seeded staff members who log the sample time. */
export interface SampleTimeWorkers {
  /** Sam Support (`support@…`). */
  support: string;
  /** Morgan Manager (`manager@…`). */
  manager: string;
}

/** One entry of sample time. */
interface SampleTime {
  /** The sample request's title, the same in every flavour of the seed. */
  request: string;
  /** Who worked. */
  by: keyof SampleTimeWorkers;
  /** How many days ago the work was done, which decides its day. */
  workedDaysAgo: number;
  /** How many days ago it was logged: after its request's last sample entry. */
  loggedDaysAgo: number;
  /** The time as typed, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
  /** Whether it counts; on an internal request it never does. */
  counts: boolean;
}

/** The sample time, each request's in the order it was logged. */
const SAMPLE_TIME: readonly SampleTime[] = [
  {
    request: 'New colleague needs access to the shared mailbox',
    by: 'support',
    workedDaysAgo: 9.8,
    loggedDaysAgo: 7.5,
    minutes: 20,
    description: 'Gave Robin access to the shared mailbox and checked it with them.',
    counts: true,
  },
  {
    request: 'Wrong address on invoices',
    by: 'manager',
    workedDaysAgo: 7.8,
    loggedDaysAgo: 0.9,
    minutes: 70,
    description: 'Corrected the address in the invoice template and sent a test invoice.',
    counts: true,
  },
  {
    request: 'Move the intranet to the new server',
    by: 'support',
    workedDaysAgo: 4.8,
    loggedDaysAgo: 2.9,
    minutes: 120,
    description: 'Copied the intranet’s files to the new server.',
    counts: true,
  },
  {
    request: 'Move the intranet to the new server',
    by: 'manager',
    workedDaysAgo: 3.8,
    loggedDaysAgo: 2.8,
    minutes: 95,
    description: 'Moved the database and tested every page.',
    counts: true,
  },
  {
    request: 'Move the intranet to the new server',
    by: 'support',
    workedDaysAgo: 2.8,
    loggedDaysAgo: 2.7,
    minutes: 30,
    description: 'Showed Avery around the new intranet.',
    counts: false,
  },
  {
    request: 'The newsletter sign-up form is broken',
    by: 'manager',
    workedDaysAgo: 1.8,
    loggedDaysAgo: 1.7,
    minutes: 40,
    description: 'Tried the form in three browsers.',
    counts: true,
  },
  {
    request: 'Renew the certificate of the mail server',
    by: 'support',
    workedDaysAgo: 0.8,
    loggedDaysAgo: 0.7,
    minutes: 25,
    description: 'Ordered the new certificate.',
    counts: false,
  },
];

/**
 * Stores the sample time on the sample requests, as the staff would have
 * logged it.
 *
 * @param tx - The seed's transaction.
 * @param workers - The staff members who logged it.
 * @param timeZone - Adiutor's default time zone, which decides each entry's day.
 */
export default async function storeSampleTime(
  tx: DatabaseTransaction,
  workers: SampleTimeWorkers,
  timeZone: string,
): Promise<void> {
  const requests = await tx
    .select({
      id: schema.request.id,
      title: schema.request.title,
      companyId: schema.request.companyId,
    })
    .from(schema.request)
    .where(
      inArray(
        schema.request.title,
        SAMPLE_TIME.map(({ request }) => request),
      ),
    );
  for (const sample of SAMPLE_TIME) {
    const request = firstRow(
      requests.filter(({ title }) => title === sample.request),
      `the sample request "${sample.request}"`,
    );
    const at = new Date(Date.now() - sample.loggedDaysAgo * DAY);
    const values = {
      userId: workers[sample.by],
      workedOn: todayIn(timeZone, new Date(Date.now() - sample.workedDaysAgo * DAY)),
      minutes: sample.minutes,
      rounding: SAMPLE_TIME_ROUNDING,
      roundedMinutes: roundUpMinutes(sample.minutes, SAMPLE_TIME_ROUNDING),
      counts: request.companyId !== null && sample.counts,
      description: sample.description,
    };
    const time = firstRow(
      // eslint-disable-next-line no-await-in-loop -- One transaction: each entry after the other.
      await tx
        .insert(schema.requestTime)
        .values({ ...values, requestId: request.id, createdAt: at })
        .returning({ id: schema.requestTime.id }),
      'the sample time',
    );
    const entry = firstRow(
      // eslint-disable-next-line no-await-in-loop -- Same.
      await tx
        .insert(schema.requestEntry)
        .values({
          requestId: request.id,
          kind: 'time',
          authorId: workers[sample.by],
          authorSide: 'staff',
          toValue: 'logged',
          createdAt: at,
        })
        .returning({ id: schema.requestEntry.id }),
      'the sample time’s entry',
    );
    // eslint-disable-next-line no-await-in-loop -- Same.
    await tx
      .insert(schema.requestTimeVersion)
      .values({ ...values, timeId: time.id, entryId: entry.id, version: 1, createdAt: at });
  }
}
