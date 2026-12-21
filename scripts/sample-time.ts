/**
 * @file Sample logged time for local development (decision 0066), so a
 * request's Time card and its history have something to show: time by Sam
 * Support and Morgan Manager on a few sample requests, rounded up to a
 * quarter of an hour, entries that don't count (one of them shown to the
 * company, decision 0069) and one on an internal request, which never
 * counts, and one that was corrected after it was logged. Used by `scripts/seed-dev.ts`, after the sample requests
 * (`scripts/sample-requests.ts`) are stored. It also keeps two entries at Alpha
 * whose request was deleted for good (decision 0099), see
 * {@link storeDeletedRequestTime}. Each entry is stored as
 * `logTime` (`src/server/requests/time.ts`) would have: the time, a `time`
 * entry in the request's history and its first version; the corrected one
 * also as `changeTime` would have, with a second entry and version. Each was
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
  /**
   * How it was logged at first, when whoever logged it corrected it to what this sample says, and
   * how many days ago they did: before the next sample entry on the request was logged.
   */
  correctedFrom?: { minutes: number; description: string; correctedDaysAgo: number };
  /** The time as typed, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
  /** Whether it counts; on an internal request it never does. */
  counts: boolean;
  /** Whether it's shown to the company although it doesn't count; it isn't unless said. */
  shown?: boolean;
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
    correctedFrom: { minutes: 80, description: 'Moved the database.', correctedDaysAgo: 2.75 },
  },
  {
    request: 'Move the intranet to the new server',
    by: 'support',
    workedDaysAgo: 2.8,
    loggedDaysAgo: 2.7,
    minutes: 30,
    description: 'Showed Avery around the new intranet.',
    counts: false,
    shown: true,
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

/** One entry of time that stays from a request deleted for good. */
interface DeletedRequestTime {
  /** How many days ago the work was done, which decides its day: within Alpha's current bundle. */
  workedDaysAgo: number;
  /** The time as typed, in minutes. */
  minutes: number;
}

/** The time that stays at Alpha from a deleted request, which counts against its current bundle. */
const DELETED_REQUEST_TIME: readonly DeletedRequestTime[] = [
  { workedDaysAgo: 6.8, minutes: 30 },
  { workedDaysAgo: 5.8, minutes: 45 },
];

/** The values of logged time as one version of it holds them. */
export type LoggedTimeValues = Omit<
  typeof schema.requestTimeVersion.$inferInsert,
  'timeId' | 'entryId' | 'version' | 'createdAt'
>;

/**
 * Stores logged time as `logTime` (`src/server/requests/time.ts`) would
 * have, and each later change as `changeTime` would: the time as its last
 * version has it, and for each version a `time` entry in the request's
 * history and the version itself. Log it after the request's last entry:
 * the history is read in ID order.
 *
 * @param tx - The seed's transaction.
 * @param time - The time.
 * @param time.requestId - The request it's logged on.
 * @param time.userId - The staff member who logged it.
 * @param time.versions - How it was logged, then each change, oldest first.
 */
export async function storeLoggedTime(
  tx: DatabaseTransaction,
  time: {
    requestId: string;
    userId: string;
    versions: readonly { at: Date; change: 'logged' | 'changed'; values: LoggedTimeValues }[];
  },
): Promise<void> {
  const [first] = time.versions;
  const final = time.versions.at(-1);
  if (!first || !final) {
    return;
  }
  const stored = firstRow(
    await tx
      .insert(schema.requestTime)
      .values({
        ...final.values,
        requestId: time.requestId,
        version: time.versions.length,
        createdAt: first.at,
      })
      .returning({ id: schema.requestTime.id }),
    'the sample time',
  );
  for (const [index, version] of time.versions.entries()) {
    const entry = firstRow(
      // eslint-disable-next-line no-await-in-loop -- One transaction: each version after the other.
      await tx
        .insert(schema.requestEntry)
        .values({
          requestId: time.requestId,
          kind: 'time',
          authorId: time.userId,
          authorSide: 'staff',
          toValue: version.change,
          createdAt: version.at,
        })
        .returning({ id: schema.requestEntry.id }),
      'the sample time’s entry',
    );
    // eslint-disable-next-line no-await-in-loop -- Same.
    await tx.insert(schema.requestTimeVersion).values({
      ...version.values,
      timeId: stored.id,
      entryId: entry.id,
      version: index + 1,
      createdAt: version.at,
    });
  }
}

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
    const userId = workers[sample.by];
    const final = {
      userId,
      workedOn: todayIn(timeZone, new Date(Date.now() - sample.workedDaysAgo * DAY)),
      minutes: sample.minutes,
      rounding: SAMPLE_TIME_ROUNDING,
      roundedMinutes: roundUpMinutes(sample.minutes, SAMPLE_TIME_ROUNDING),
      counts: request.companyId !== null && sample.counts,
      shown: request.companyId !== null && !sample.counts && sample.shown === true,
      description: sample.description,
    };
    const first = sample.correctedFrom;
    // How it was logged: as the sample says, or as it was before it was corrected.
    const versions = [
      {
        at,
        change: 'logged' as const,
        values: first
          ? {
              ...final,
              minutes: first.minutes,
              roundedMinutes: roundUpMinutes(first.minutes, SAMPLE_TIME_ROUNDING),
              description: first.description,
            }
          : final,
      },
      ...(first
        ? [
            {
              at: new Date(Date.now() - first.correctedDaysAgo * DAY),
              change: 'changed' as const,
              values: final,
            },
          ]
        : []),
    ];
    // eslint-disable-next-line no-await-in-loop -- One transaction: each entry after the other.
    await storeLoggedTime(tx, { requestId: request.id, userId, versions });
  }
}

/**
 * Stores the time that stays of a request a staff Admin deleted for good
 * (decision 0099), as `deleteRequest` leaves it: entries that count, without
 * a request (`request_id` empty) or a description, that say what the request
 * was (`deleted_from` is `company`) and whose company it was. They count
 * against Alpha's current bundle and show on its Hours tab and in the hours
 * report as "A deleted request". Nothing else is left of the request, its
 * history and versions included, so they have no version of their own.
 *
 * @param tx - The seed's transaction.
 * @param alphaId - Alpha, a company with a current bundle.
 * @param workerId - The staff member who logged the time before the request was deleted.
 * @param timeZone - Adiutor's default time zone, which decides each entry's day.
 */
export async function storeDeletedRequestTime(
  tx: DatabaseTransaction,
  alphaId: string,
  workerId: string,
  timeZone: string,
): Promise<void> {
  await tx.insert(schema.requestTime).values(
    DELETED_REQUEST_TIME.map((sample) => ({
      requestId: null,
      deletedFrom: 'company' as const,
      companyId: alphaId,
      userId: workerId,
      workedOn: todayIn(timeZone, new Date(Date.now() - sample.workedDaysAgo * DAY)),
      minutes: sample.minutes,
      rounding: SAMPLE_TIME_ROUNDING,
      roundedMinutes: roundUpMinutes(sample.minutes, SAMPLE_TIME_ROUNDING),
      counts: true,
      shown: false,
      description: '',
      createdAt: new Date(Date.now() - (sample.workedDaysAgo - 0.1) * DAY),
    })),
  );
}
