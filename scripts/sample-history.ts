/**
 * @file A year of sample history for local development, so the reports and
 * their graphs have something to show: requests raised in Alpha and Beta and
 * internal requests from about a year ago up to a month ago, each triaged,
 * replied to, worked on and closed as the staff and the company would have
 * done it, a few cancelled, a few reopened and done again, some raised by
 * the staff for the company, and some with logged time. Used by
 * `scripts/seed-dev.ts` after the sample requests (`scripts/sample-requests.ts`),
 * so their numbers stay as they are, and by the one-off scripts that add it
 * to a database that's already seeded.
 *
 * It's made from a fixed seed, so every run makes the same history, at the
 * same distance from today. Every request is closed at least 26 days ago, so
 * the lists of active requests and the board look as they did, and time is
 * worked at least 32 days ago, counted only where it leaves today's reserved
 * hours as the sample bundles (`scripts/sample-bundles.ts`) have them: Alpha's
 * within 3 hours of the bundle that ended (from 120 to 30 days ago) or before
 * it, Beta's before its trial hours.
 */
import { and, gte, lte } from 'drizzle-orm';

import type { DatabaseTransaction } from '../src/db';
import * as schema from '../src/db/schema';
import { todayIn } from '../src/lib/calendar';
import { roundUpMinutes } from '../src/lib/hours';
import type { RequestPriority } from '../src/lib/requests';
import storeRequests, {
  type SampleEntry,
  type SamplePerson,
  type SampleRequest,
} from '../tests/database/store-requests';
import { SAMPLE_TIME_ROUNDING, storeLoggedTime } from './sample-time';

/** An hour in milliseconds. */
const HOUR = 60 * 60 * 1000;

/** A day in milliseconds. */
const DAY = 24 * HOUR;

/** How many days ago the history starts. */
const FIRST_DAY = 365;

/** How many days ago the last request of the history is raised. */
const LAST_RAISED_DAY = 33;

/** How many days ago, at the latest, each request of the history is closed. */
const LAST_CLOSED_DAY = 26;

/** How many days ago, at the latest, time is worked. */
const LAST_WORKED_DAY = 32;

/** The days ago Alpha's bundle that ended ran, between which its counted time is kept small. */
const ALPHA_BUNDLE_DAYS = { from: 120, until: 30 } as const;

/** The most of Alpha's time that counts while that bundle ran, in minutes: less than it held. */
const ALPHA_BUNDLE_BUDGET = 180;

/** The day Beta's trial hours start, before which its time may count. */
const BETA_BUNDLE_DAY = 30;

/** The seeded users and companies the history is about. */
export interface SampleHistoryWorld {
  /** The first company (Alpha). */
  alpha: string;
  /** The second company (Beta). */
  beta: string;
  /** Avery Alpha, Alpha's Admin. */
  alphaAdmin: string;
  /** Casey Client, a Client in Alpha. */
  alphaClient: string;
  /** Mika Multi, Beta's Admin. */
  multi: string;
  /** Sam Support, on the staff. */
  support: string;
  /** Morgan Manager, on the staff. */
  manager: string;
}

/** One entry of time logged on a request of the history. */
export interface SampleHistoryTime {
  /** The request's place in {@link SampleHistory.requests}. */
  request: number;
  /** Who worked. */
  userId: string;
  /** When it was logged: after the request's last entry. */
  at: Date;
  /** The day it was worked, as a moment in it. */
  workedAt: Date;
  /** The time as typed, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
  /** Whether it counts; on an internal request it never does. */
  counts: boolean;
}

/** The history: its requests, in the order of their numbers, and the time logged on them. */
export interface SampleHistory {
  /** The requests, oldest first. */
  requests: SampleRequest[];
  /** The time logged on them. */
  time: SampleHistoryTime[];
}

/** What a request of the history can be about. */
interface Topic {
  /** The request type's key. */
  type: 'hotfix' | 'bug' | 'support' | 'new_feature';
  /** Its title. */
  title: string;
  /** What's asked. */
  description: string;
  /** What the staff do, for the logged time. */
  work: string;
}

/** The topics, which the requests take in turn with a little chance. */
const TOPICS: readonly Topic[] = [
  {
    type: 'hotfix',
    title: 'The shop’s checkout fails',
    description: 'Customers get an error when they pay. Nobody can order right now.',
    work: 'Found the expired certificate of the payment page and renewed it.',
  },
  {
    type: 'hotfix',
    title: 'Nobody can sign in to the intranet',
    description: 'Since this morning the intranet says our passwords are wrong.',
    work: 'Restarted the sign-in service and cleared its cache.',
  },
  {
    type: 'hotfix',
    title: 'The website is down',
    description: 'Our website shows an error page for everyone.',
    work: 'Freed disk space on the web server and started it again.',
  },
  {
    type: 'bug',
    title: 'The printer on the second floor prints blank pages',
    description: 'Everything we send to it comes out empty.',
    work: 'Replaced the toner and updated the printer’s driver.',
  },
  {
    type: 'bug',
    title: 'Emails to customers end up in their spam',
    description: 'Several customers found our order confirmations in their spam folder.',
    work: 'Added the missing mail record and checked the confirmations again.',
  },
  {
    type: 'bug',
    title: 'The calendar shows meetings an hour late',
    description: 'Since the clocks changed, every meeting shows an hour later than planned.',
    work: 'Set the right time zone on the calendar server.',
  },
  {
    type: 'bug',
    title: 'The shared drive is slow',
    description: 'Opening a file on the shared drive takes a minute.',
    work: 'Moved the drive’s index to the new disk.',
  },
  {
    type: 'bug',
    title: 'Search on the website finds nothing',
    description: 'Every search on our website says there are no results.',
    work: 'Rebuilt the search index and scheduled it every night.',
  },
  {
    type: 'bug',
    title: 'The VPN drops every few minutes',
    description: 'Working from home, the connection to the office keeps dropping.',
    work: 'Raised the VPN’s time-out and updated the clients.',
  },
  {
    type: 'support',
    title: 'A new colleague needs a laptop and an account',
    description: 'Someone starts on Monday and needs a laptop, an email address and access.',
    work: 'Set up the laptop and the account, and handed them over.',
  },
  {
    type: 'support',
    title: 'How do we share a calendar with a customer?',
    description: 'We want a customer to see when we have time, without the details.',
    work: 'Explained how to share free and busy times.',
  },
  {
    type: 'support',
    title: 'Reset the password of a shared mailbox',
    description: 'Nobody knows the password of the sales mailbox anymore.',
    work: 'Reset the password and stored it in the password manager.',
  },
  {
    type: 'support',
    title: 'Add someone to the finance folder',
    description: 'Our new bookkeeper needs to read and change the finance folder.',
    work: 'Gave access to the finance folder and checked it with them.',
  },
  {
    type: 'support',
    title: 'Move a mailbox to a new name',
    description: 'A colleague changed their name and wants their address to match.',
    work: 'Renamed the mailbox and kept the old address as an alias.',
  },
  {
    type: 'support',
    title: 'Which backup holds last month’s files?',
    description: 'We need a file as it was at the end of last month.',
    work: 'Restored the file from the backup of the last day of the month.',
  },
  {
    type: 'new_feature',
    title: 'Add a contact form to the website',
    description: 'We’d like visitors to be able to send us a question from the website.',
    work: 'Built the contact form and the emails it sends.',
  },
  {
    type: 'new_feature',
    title: 'Send invoices from the shop automatically',
    description: 'Each order should send its invoice without anyone doing it by hand.',
    work: 'Connected the shop to the bookkeeping and tested the invoices.',
  },
  {
    type: 'new_feature',
    title: 'A dashboard of this week’s orders',
    description: 'We want to see the week’s orders at a glance, by product.',
    work: 'Built the dashboard and its daily refresh.',
  },
  {
    type: 'new_feature',
    title: 'Sign in to the intranet with the office accounts',
    description: 'One account for everything would save everyone a password.',
    work: 'Set up single sign-on for the intranet and moved the accounts.',
  },
];

/** What the staff answer first, in turn. */
const FIRST_REPLIES: readonly string[] = [
  'Thanks, we’re looking into it.',
  'We’ve picked this up and will let you know.',
  'Thanks for the details. We’ll start on it today.',
  'Got it. We’ll get back to you as soon as we know more.',
];

/** What the staff ask when they need the company. */
const QUESTIONS: readonly string[] = [
  'Could you tell us when it last worked as it should?',
  'Does this happen for everyone, or for some people?',
  'Can you send us a screenshot of what you see?',
];

/** What the company answers. */
const ANSWERS: readonly string[] = [
  'It worked fine until yesterday.',
  'For everyone at the office.',
  'Here it is: the page stays empty.',
];

/** What the staff say when it's done. */
const DONE_REPLIES: readonly string[] = [
  'This is fixed. Let us know if anything still looks wrong.',
  'Done. Everything works again.',
  'It’s in place now.',
];

/** How long each type of request takes to finish, in days: the least and the most. */
const DURATION: Record<Topic['type'], readonly [number, number]> = {
  hotfix: [0.1, 1.5],
  bug: [1, 9],
  support: [0.3, 4],
  new_feature: [8, 40],
};

/** The priority each type starts with, as its seeded type gives it. */
const PRIORITY: Record<Topic['type'], RequestPriority> = {
  hotfix: 'high',
  bug: 'normal',
  support: 'normal',
  new_feature: 'low',
};

/** Minutes the staff typed for a piece of work, which time takes at random. */
const MINUTES: readonly number[] = [15, 20, 30, 40, 45, 60, 75, 90, 120];

/** The modulus of the generator of numbers: a prime, 2³¹ − 1. */
const MODULUS = 2_147_483_647;

/**
 * A generator of numbers from 0 up to 1 that gives the same ones every run
 * (the Park–Miller "minimal standard" generator, which needs only whole
 * numbers below 2⁵³).
 *
 * @param seed - Where it starts, from 1 up to {@link MODULUS}.
 * @returns The next number each time it's called.
 */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % MODULUS;
    return (state - 1) / (MODULUS - 1);
  };
}

/**
 * Builds the history.
 *
 * @param world - IDs of the seeded companies and users.
 * @param now - The moment it's built at, which every date is counted back from.
 * @returns The requests, oldest first, and the time logged on them.
 */
export default function sampleHistory(world: SampleHistoryWorld, now = Date.now()): SampleHistory {
  const random = seededRandom(20_261_210);
  /**
   * A number between two, at random.
   *
   * @param least - The least.
   * @param most - The most.
   * @returns The number.
   */
  const between = (least: number, most: number) => least + random() * (most - least);
  /**
   * One of a list, at random.
   *
   * @param list - The list, which isn't empty.
   * @returns One of it.
   */
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  const sam: SamplePerson = { id: world.support, side: 'staff' };
  const morgan: SamplePerson = { id: world.manager, side: 'staff' };
  const companies = [
    {
      id: world.alpha,
      people: [
        { id: world.alphaAdmin, side: 'company' },
        { id: world.alphaClient, side: 'company' },
      ] satisfies SamplePerson[],
      perDay: 0.3,
    },
    {
      id: world.beta,
      people: [{ id: world.multi, side: 'company' }] satisfies SamplePerson[],
      perDay: 0.15,
    },
    { id: null, people: [sam, morgan], perDay: 0.07 },
  ] as const;
  const lastClosed = now - LAST_CLOSED_DAY * DAY;
  const lastWorked = now - LAST_WORKED_DAY * DAY;
  let alphaBudget = ALPHA_BUNDLE_BUDGET;
  const requests: SampleRequest[] = [];
  const time: SampleHistoryTime[] = [];

  for (let daysAgo = FIRST_DAY; daysAgo >= LAST_RAISED_DAY; daysAgo -= 1) {
    const day = now - daysAgo * DAY;
    const weekday = new Date(day).getUTCDay();
    // Fewer requests at weekends, and more as the year goes on.
    const busy =
      (weekday === 0 || weekday === 6 ? 0.2 : 1) *
      (0.7 + (0.6 * (FIRST_DAY - daysAgo)) / FIRST_DAY);
    for (const place of companies) {
      if (random() < place.perDay * busy) {
        const topic = pick(TOPICS);
        // In working hours (UTC), on that day.
        const at = Math.floor(day / DAY) * DAY + between(7, 16) * HOUR;
        const internal = place.id === null;
        // Now and then the staff raise a company's request for it.
        const raisedBy = !internal && random() < 0.15 ? pick([sam, morgan]) : pick(place.people);
        const contact = internal ? raisedBy : pick(place.people);
        const staff = pick([sam, morgan]);
        const [least, most] = DURATION[topic.type];
        const entries: SampleEntry[] = [];
        const triaged = at + between(0.3, 20) * HOUR;
        entries.push(
          { by: staff, at: new Date(triaged), assign: 'assigned', subject: staff.id },
          { by: staff, at: new Date(triaged), change: 'status', from: 'open', to: 'todo' },
        );
        if (!internal) {
          entries.push({
            by: staff,
            at: new Date(at + between(0.5, 30) * HOUR),
            reply: pick(FIRST_REPLIES),
          });
        }
        const started = triaged + between(0.5, 48) * HOUR;
        entries.push({
          by: staff,
          at: new Date(started),
          change: 'status',
          from: 'todo',
          to: 'in_progress',
        });
        let finished = started + between(least, most) * DAY;
        const outcome = random();
        let status: 'done' | 'cancelled' = 'done';
        if (outcome < 0.1) {
          // Not needed anymore: the company (or the staff, for their own) cancels it.
          status = 'cancelled';
          entries.push({
            by: contact,
            at: new Date(finished),
            change: 'status',
            from: 'in_progress',
            to: 'cancelled',
          });
        } else {
          if (!internal && random() < 0.3) {
            // A question for the company, answered before the work goes on.
            const asked = started + (finished - started) * between(0.2, 0.5);
            const answered = asked + between(1, 30) * HOUR;
            entries.push(
              { by: staff, at: new Date(asked), reply: pick(QUESTIONS) },
              {
                by: staff,
                at: new Date(asked),
                change: 'status',
                from: 'in_progress',
                to: 'waiting',
              },
              { by: contact, at: new Date(answered), reply: pick(ANSWERS) },
              {
                by: contact,
                at: new Date(answered),
                change: 'status',
                from: 'waiting',
                to: 'in_progress',
              },
            );
            finished = Math.max(finished, answered + between(1, 24) * HOUR);
          }
          entries.push(
            ...(internal
              ? []
              : [
                  {
                    by: staff,
                    at: new Date(finished),
                    reply: pick(DONE_REPLIES),
                  } satisfies SampleEntry,
                ]),
            {
              by: staff,
              at: new Date(finished),
              change: 'status',
              from: 'in_progress',
              to: 'done',
            },
          );
          if (random() < 0.1) {
            // Reopened: it wasn't quite right, and done again after another look.
            const reopened = finished + between(1, 6) * DAY;
            finished = reopened + between(0.2, 3) * DAY;
            entries.push(
              {
                by: contact,
                at: new Date(reopened),
                reply: internal
                  ? 'It came back, so I opened it again.'
                  : 'It happens again since this morning.',
              },
              { by: contact, at: new Date(reopened), change: 'status', from: 'done', to: 'open' },
              {
                by: staff,
                at: new Date(reopened + between(1, 10) * HOUR),
                change: 'status',
                from: 'open',
                to: 'in_progress',
              },
              {
                by: staff,
                at: new Date(finished),
                change: 'status',
                from: 'in_progress',
                to: 'done',
              },
            );
          }
        }
        // Closed a month ago at the latest: squeeze the history into the days it has.
        const last = Math.max(...entries.map((entry) => entry.at.getTime()));
        const limit = lastClosed - between(0, 48) * HOUR;
        if (last > limit) {
          const scale = (limit - at) / (last - at);
          entries.forEach((entry) => {
            Object.assign(entry, { at: new Date(at + (entry.at.getTime() - at) * scale) });
          });
          finished = at + (finished - at) * scale;
        }
        entries.sort((a, b) => a.at.getTime() - b.at.getTime());
        const index = requests.length;
        requests.push({
          companyId: place.id,
          title: topic.title,
          description: topic.description,
          type: topic.type,
          priority: PRIORITY[topic.type],
          status,
          raisedBy,
          at: new Date(at),
          entries,
          assignees: [staff.id],
        });
        // Time for most of the work done, worked before it was closed and a month ago at the latest.
        if (status === 'done' && random() < 0.65) {
          const workedAt = Math.min(started + (finished - started) * between(0.2, 0.9), lastWorked);
          const minutes = pick(MINUTES);
          const workedDaysAgo = (now - workedAt) / DAY;
          let counts = false;
          if (place.id === world.alpha) {
            // A day more on each side: the bundle runs by days in Adiutor's zone, which may put
            // time worked a little more than 120 days ago on its first day.
            const inBundle =
              workedDaysAgo <= ALPHA_BUNDLE_DAYS.from + 1 &&
              workedDaysAgo > ALPHA_BUNDLE_DAYS.until - 1;
            const rounded = roundUpMinutes(minutes, SAMPLE_TIME_ROUNDING);
            counts = !inBundle || rounded <= alphaBudget;
            if (inBundle && counts) {
              alphaBudget -= rounded;
            }
          } else if (place.id === world.beta) {
            counts = workedDaysAgo > BETA_BUNDLE_DAY;
          }
          time.push({
            request: index,
            userId: staff.id,
            at: new Date(Math.max(...entries.map((entry) => entry.at.getTime())) + HOUR),
            workedAt: new Date(workedAt),
            minutes,
            description: topic.work,
            counts,
          });
        }
      }
    }
  }
  return { requests, time };
}

/**
 * Reads the IDs of requests by their numbers.
 *
 * @param tx - The seed's transaction.
 * @param firstNumber - The first number.
 * @param count - How many numbers from it.
 * @returns Each request's ID, by number.
 */
async function requestIds(
  tx: DatabaseTransaction,
  firstNumber: number,
  count: number,
): Promise<Map<number, string>> {
  const rows = await tx
    .select({ id: schema.request.id, number: schema.request.number })
    .from(schema.request)
    .where(
      and(
        gte(schema.request.number, firstNumber),
        lte(schema.request.number, firstNumber + count - 1),
      ),
    );
  return new Map(rows.map(({ id, number }) => [number, id]));
}

/**
 * Stores the history after the requests that are there, numbered on from
 * them, and the time logged on its requests, as the staff would have logged it.
 *
 * @param tx - The seed's transaction.
 * @param world - IDs of the seeded companies and users.
 * @param firstNumber - The first request's number: one more than the last one there.
 * @param timeZone - Adiutor's default time zone, which decides each time entry's day.
 * @returns How many requests it stored.
 */
export async function storeSampleHistory(
  tx: DatabaseTransaction,
  world: SampleHistoryWorld,
  firstNumber: number,
  timeZone: string,
): Promise<number> {
  const history = sampleHistory(world);
  await storeRequests(tx, history.requests, firstNumber);
  const ids = await requestIds(tx, firstNumber, history.requests.length);
  for (const entry of history.time) {
    const requestId = ids.get(firstNumber + entry.request);
    if (requestId) {
      const values = {
        userId: entry.userId,
        workedOn: todayIn(timeZone, entry.workedAt),
        minutes: entry.minutes,
        rounding: SAMPLE_TIME_ROUNDING,
        roundedMinutes: roundUpMinutes(entry.minutes, SAMPLE_TIME_ROUNDING),
        counts: entry.counts,
        shown: false,
        description: entry.description,
      };
      // eslint-disable-next-line no-await-in-loop -- One transaction: each entry after the other.
      await storeLoggedTime(tx, {
        requestId,
        userId: entry.userId,
        versions: [{ at: entry.at, change: 'logged', values }],
      });
    }
  }
  return history.requests.length;
}
