/**
 * @file Sample data for the newer features of requests, for local development
 * and the documentation's pictures, used by `scripts/seed-dev.ts` after the
 * sample requests, the SLAs, tags and custom fields: saved replies (decision 0074), a
 * link between two requests and duplicates merged and still to merge
 * (decision 0077), ratings of done requests (decision 0079, with the setting
 * turned on), what came by email (decision 0072: a request raised, and a
 * reply sent, by email), an internal note, which the staff's search finds
 * (decision 0080), and a request whose description was edited twice, the
 * oldest earlier version deleted for good (decision 0099). Each row is stored as its service would have stored
 * it, with the history entries it leaves; the dates are relative to now, and
 * the names are those of the seed's own people. The requests it adds are
 * numbered after the others.
 */
import { and, eq, gte, inArray, isNull, like, max, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '../src/db';
import * as schema from '../src/db/schema';
import { defined, firstRow } from '../src/lib/defined';
import { linkPair, WRITTEN_TEXT_FORMAT } from '../src/lib/requests';
import { syncDeadlines } from '../src/server/requests';
import { writeSettings } from '../src/server/settings';
import storeRequests, { type SamplePerson } from '../tests/database/store-requests';

/** An hour in milliseconds. */
const HOUR = 60 * 60 * 1000;

/** A day in milliseconds. */
const DAY = 24 * HOUR;

/** The seeded companies the extras are about. */
export interface ExtrasCompanies {
  /** The first company (Alpha). */
  alpha: string;
  /** The second company (Beta). */
  beta: string;
}

/** The seeded people the extras are about. */
export interface ExtrasPeople {
  /** Alex Admin, a staff Admin, who keeps a saved reply of their own. */
  admin: string;
  /** Morgan Manager, who links and merges requests and writes the internal note. */
  manager: string;
  /** Sam Support, who cancels the duplicate it merged. */
  support: string;
  /** Avery Alpha, Alpha's Admin. */
  alphaAdmin: string;
  /** Casey Client, a Client in Alpha. */
  alphaClient: string;
  /** Mika Multi, Beta's Admin. */
  multi: string;
}

/** A saved reply to add: its title and its text, with its placeholders as written. */
interface SampleSavedReply {
  /** What it's found by in the list. */
  title: string;
  /** Its text in Markdown. */
  body: string;
}

/** The saved replies every staff member can use. */
const SHARED_REPLIES: readonly SampleSavedReply[] = [
  {
    title: 'Ask for more details',
    body: 'Hi {{requester}},\n\nThanks for your request. Could you tell us which browser and device you use, and what you see on your screen when it goes wrong? A screenshot helps a lot.\n\nKind regards,\n{{me}}',
  },
  {
    title: 'Fixed, please check',
    body: 'Hi {{requester}},\n\nWe fixed the problem in {{number}}. Could you check that it works for you now? If it does, you can mark the request as done.\n\nKind regards,\n{{me}}',
  },
];

/** The saved reply Alex Admin keeps for themselves. */
const OWN_REPLY: SampleSavedReply = {
  title: 'Still a problem?',
  body: 'Hi {{requester}},\n\nWe haven’t heard back about {{number}} yet. Is it still a problem for you? If we don’t hear from you, we’ll close the request in a week.\n\nKind regards,\n{{me}}',
};

/** The stars the sample ratings give, in the order they're handed out. */
const STARS = [5, 4, 5, 5, 3, 4, 5, 2, 5, 4, 5, 4, 3, 5, 5, 4] as const;

/** What a few sample ratings say, handed out to every fourth rating. */
const RATING_COMMENTS = [
  'Quick and friendly, thank you.',
  'Solved, but it took a few days longer than we hoped.',
  'Clear explanation of what went wrong.',
  'Exactly what we needed.',
  'Works now. We would have liked an update halfway.',
] as const;

/** How many days back done requests are rated: the ratings of the last few months. */
const RATED_SINCE_DAYS = 150;

/** The request in Alpha that the duplicates repeat and that holds the three custom field values. */
const ORIGINAL_TITLE = 'Checkout shows an error after paying';

/** The request in Alpha that the original is related to. */
const RELATED_TITLE = 'Wrong address on invoices';

/** The request the sample ratings leave unrated, so a rating can be shown being given. */
const UNRATED_TITLE = 'New colleague needs access to the shared mailbox';

/**
 * Adds the saved replies: two shared ones, and one of Alex Admin's own.
 *
 * @param tx - The seed's transaction.
 * @param adminId - Alex Admin, the owner of the own reply.
 */
async function seedSavedReplies(tx: DatabaseTransaction, adminId: string): Promise<void> {
  await tx
    .insert(schema.savedReply)
    .values([
      ...SHARED_REPLIES.map((reply) => ({ ...reply, ownerUserId: null })),
      { ...OWN_REPLY, ownerUserId: adminId },
    ]);
}

/**
 * Finds sample requests by title.
 *
 * @param tx - The seed's transaction.
 * @param titles - The titles, which are the same in every flavour of the seed.
 * @returns Their IDs by title.
 */
async function requestsByTitle(
  tx: DatabaseTransaction,
  titles: readonly string[],
): Promise<Map<string, string>> {
  const found = await tx
    .select({ id: schema.request.id, title: schema.request.title })
    .from(schema.request)
    .where(inArray(schema.request.title, [...titles]));
  return new Map(found.map(({ id, title }) => [title, id]));
}

/**
 * Links two requests as related, as `linkRequests` does: a row with the
 * lower ID first, and an entry in both histories, which only the staff see.
 *
 * @param tx - The seed's transaction.
 * @param staffId - Who linked them.
 * @param ids - The two requests.
 * @param at - When they were linked.
 */
async function storeLink(
  tx: DatabaseTransaction,
  staffId: string,
  ids: readonly [string, string],
  at: Date,
): Promise<void> {
  const [first, second] = linkPair(...ids);
  await tx
    .insert(schema.requestLink)
    .values({ requestId: first, otherRequestId: second, createdAt: at });
  await tx.insert(schema.requestEntry).values(
    (
      [
        [first, second],
        [second, first],
      ] as const
    ).map(([on, about]) => ({
      requestId: on,
      kind: 'link' as const,
      authorId: staffId,
      authorSide: 'staff' as const,
      relatedRequestId: about,
      toValue: 'linked',
      createdAt: at,
    })),
  );
}

/** The request the internal note is on, and what it says: a word only it has, for the search. */
const NOTE = {
  request: 'Wrong address on invoices',
  text: 'The email that carries the invoice uses a template of its own. I asked finance for the template with the new address.',
  hoursAgo: 20,
} as const;

/**
 * Adds an internal note to a seeded request, as `addNote` does: a `note`
 * entry at the end of the history (entries are read in ID order, and the
 * sample ones have IDs from the seed's run too, so it's added after them), which only the staff read and which
 * doesn't move the request's last activity.
 *
 * @param tx - The seed's transaction.
 * @param staffId - Who wrote it.
 */
async function seedNote(tx: DatabaseTransaction, staffId: string): Promise<void> {
  const requestId = (await requestsByTitle(tx, [NOTE.request])).get(NOTE.request);
  if (requestId === undefined) {
    return;
  }
  const at = new Date(Date.now() - NOTE.hoursAgo * 3_600_000);
  await tx.insert(schema.requestEntry).values({
    requestId,
    kind: 'note',
    authorId: staffId,
    authorSide: 'staff',
    body: NOTE.text,
    createdAt: at,
  });
}

/**
 * The request whose description was edited twice, so it has two earlier versions: the older one
 * held a password, which a staff Admin deleted for good (decision 0099), the newer one is kept.
 */
const EDITED: {
  request: string;
  /** What the description said before each edit, oldest first; no text for a deleted version. */
  versions: readonly { daysAgo: number; text: string | null }[];
} = {
  request: 'The newsletter sign-up form is broken',
  versions: [
    { daysAgo: 2.6, text: null },
    { daysAgo: 2.2, text: 'The form says "Something went wrong" when I press Sign up.' },
  ],
};

/**
 * Stores two earlier versions of a sample request's description, as
 * `editRequestDescription` keeps them (`request_text_version`, one row per
 * edit, by a staff member), and marks the description edited. The older
 * version was deleted afterwards as `deleteRequestTextVersion` does: its
 * text is empty and `deleted_at` is set, and the row stays, since the number
 * of versions is what an edit is checked against. The edits and the
 * deletion leave nothing in the request's history, and the deletion's audit
 * event isn't seeded.
 *
 * @param tx - The seed's transaction.
 * @param staffId - Who edited the description, and then deleted the old version.
 */
async function seedDeletedVersion(tx: DatabaseTransaction, staffId: string): Promise<void> {
  const requestId = (await requestsByTitle(tx, [EDITED.request])).get(EDITED.request);
  if (requestId === undefined) {
    return;
  }
  const edited = new Date(Date.now() - 2.2 * DAY);
  await tx
    .update(schema.request)
    .set({ descriptionEditedAt: edited })
    .where(eq(schema.request.id, requestId));
  for (const version of EDITED.versions) {
    const at = new Date(Date.now() - version.daysAgo * DAY);
    // eslint-disable-next-line no-await-in-loop -- One transaction: each version after the other.
    await tx.insert(schema.requestTextVersion).values({
      requestId,
      body: version.text ?? '',
      deletedAt: version.text === null ? new Date(at.getTime() + HOUR) : null,
      bodyFormat: WRITTEN_TEXT_FORMAT,
      editedBy: staffId,
      editedBySide: 'staff',
      createdAt: at,
    });
  }
}

/**
 * Merges a cancelled duplicate into the request it repeats, as `mergeRequest`
 * does: the status entry that cancelled it, both `merge` entries, the
 * duplicate pointing to the original, the original's last activity moved and
 * the duplicate's people following the original.
 *
 * @param tx - The seed's transaction.
 * @param staffId - Who merged it.
 * @param duplicate - The duplicate, stored as open.
 * @param duplicate.id - Its ID.
 * @param duplicate.followers - The people on it.
 * @param originalId - The request it repeats.
 * @param at - When it was merged.
 */
async function storeMerge(
  tx: DatabaseTransaction,
  staffId: string,
  duplicate: { id: string; followers: readonly string[] },
  originalId: string,
  at: Date,
): Promise<void> {
  const staff = { authorId: staffId, authorSide: 'staff' as const, createdAt: at };
  // One after another: a request's entries are read in ID order.
  await tx.insert(schema.requestEntry).values({
    ...staff,
    requestId: duplicate.id,
    kind: 'status',
    fromValue: 'open',
    toValue: 'cancelled',
  });
  await tx.insert(schema.requestEntry).values({
    ...staff,
    requestId: duplicate.id,
    kind: 'merge',
    relatedRequestId: originalId,
    toValue: 'into',
  });
  await tx.insert(schema.requestEntry).values({
    ...staff,
    requestId: originalId,
    kind: 'merge',
    relatedRequestId: duplicate.id,
    toValue: 'from',
  });
  await tx
    .update(schema.request)
    .set({ status: 'cancelled', mergedIntoId: originalId, lastActivityAt: at })
    .where(eq(schema.request.id, duplicate.id));
  await tx
    .update(schema.request)
    .set({ lastActivityAt: at })
    .where(eq(schema.request.id, originalId));
  await tx
    .insert(schema.requestParticipant)
    .values(
      duplicate.followers.map((userId) => ({
        requestId: originalId,
        userId,
        role: 'subscriber' as const,
      })),
    )
    .onConflictDoNothing();
}

/**
 * Adds the requests that show links and merges: a duplicate of the checkout
 * request merged into it, one that's still to merge, and a link between the
 * checkout request and the invoices request.
 *
 * @param tx - The seed's transaction.
 * @param people - The seeded people.
 * @param companies - The seeded companies.
 * @param firstNumber - The number the first new request gets.
 * @returns How many requests were added.
 */
async function seedLinks(
  tx: DatabaseTransaction,
  people: ExtrasPeople,
  companies: ExtrasCompanies,
  firstNumber: number,
): Promise<number> {
  const now = Date.now();
  /**
   * A time before now.
   *
   * @param days - How many days before.
   * @param hours - And how many hours.
   * @returns The time.
   */
  const ago = (days: number, hours = 0) => new Date(now - days * DAY - hours * HOUR);
  const casey: SamplePerson = { id: people.alphaClient, side: 'company' };
  const avery: SamplePerson = { id: people.alphaAdmin, side: 'company' };
  const numbers = await storeRequests(
    tx,
    [
      {
        companyId: companies.alpha,
        title: 'Error page after paying in the shop',
        description:
          'After I pay I get an error page, but my bank says the money has gone.\nIs my order placed?',
        type: 'bug',
        priority: 'normal',
        raisedBy: casey,
        at: ago(0, 5),
      },
      {
        companyId: companies.alpha,
        title: 'Orders fail on the confirmation page',
        description: 'Customers pay, and then the confirmation page doesn’t load.',
        type: 'bug',
        priority: 'normal',
        raisedBy: avery,
        at: ago(0, 2),
      },
    ],
    firstNumber,
  );
  const ids = await requestsByTitle(tx, [
    ORIGINAL_TITLE,
    RELATED_TITLE,
    'Error page after paying in the shop',
  ]);
  const originalId = defined(ids.get(ORIGINAL_TITLE), 'the checkout request');
  await storeLink(
    tx,
    people.manager,
    [originalId, defined(ids.get(RELATED_TITLE), 'the invoices request')],
    ago(0, 4),
  );
  await storeMerge(
    tx,
    people.support,
    {
      id: defined(ids.get('Error page after paying in the shop'), 'the duplicate'),
      followers: [people.alphaClient],
    },
    originalId,
    ago(0, 3),
  );
  return numbers.length;
}

/**
 * Turns ratings on and rates some done requests of the year's history, as
 * `rateRequest` would have: a row per request and a `rating` entry, by
 * someone at the company a day or so after it was done, spread over the last
 * few months with a few comments.
 *
 * @param tx - The seed's transaction.
 * @param people - The seeded people.
 * @param companies - The seeded companies.
 */
async function seedRatings(
  tx: DatabaseTransaction,
  people: ExtrasPeople,
  companies: ExtrasCompanies,
): Promise<void> {
  await writeSettings(tx, { 'ratings.enabled': true });
  const doneAt = max(schema.requestEntry.createdAt);
  const done = await tx
    .select({
      id: schema.request.id,
      companyId: schema.request.companyId,
      doneAt,
    })
    .from(schema.request)
    .innerJoin(
      schema.requestEntry,
      and(
        eq(schema.requestEntry.requestId, schema.request.id),
        eq(schema.requestEntry.kind, 'status'),
        eq(schema.requestEntry.toValue, 'done'),
      ),
    )
    .where(
      and(
        eq(schema.request.status, 'done'),
        isNull(schema.request.mergedIntoId),
        inArray(schema.request.companyId, [companies.alpha, companies.beta]),
        sql`${schema.request.title} <> ${UNRATED_TITLE}`,
      ),
    )
    .groupBy(schema.request.id)
    .having(sql`${doneAt} > now() - ${RATED_SINCE_DAYS} * interval '1 day'`)
    .orderBy(doneAt);
  const now = Date.now();
  const raters = {
    [companies.alpha]: [people.alphaAdmin, people.alphaClient],
    [companies.beta]: [people.multi],
  };
  // Every other done request is rated: the others stay as they are, as most are.
  const rated = done
    .filter((_, index) => index % 2 === 0)
    .flatMap((row, index) => {
      const company = row.companyId;
      const by = company === null ? [] : (raters[company] ?? []);
      const ratedBy = by[index % by.length];
      if (ratedBy === undefined) {
        return [];
      }
      return [
        {
          requestId: row.id,
          stars: STARS[index % STARS.length] ?? 5,
          comment:
            index % 4 === 0
              ? (RATING_COMMENTS[(index / 4) % RATING_COMMENTS.length] ?? null)
              : null,
          ratedById: ratedBy,
          ratedAt: new Date(
            Math.min(now, (row.doneAt ?? new Date(now)).getTime() + (20 + (index % 5) * 6) * HOUR),
          ),
        },
      ];
    });
  if (rated.length === 0) {
    return;
  }
  await tx
    .insert(schema.requestRating)
    .values(rated.map((rating) => ({ ...rating, createdAt: rating.ratedAt })));
  await tx.insert(schema.requestEntry).values(
    rated.map(({ requestId, stars, ratedById, ratedAt }) => ({
      requestId,
      kind: 'rating' as const,
      authorId: ratedById,
      authorSide: 'company' as const,
      toValue: String(stars),
      createdAt: ratedAt,
    })),
  );
  // A rating is news on the request, so its last activity moves to it, as the service does.
  for (const { requestId, ratedAt } of rated) {
    // eslint-disable-next-line no-await-in-loop -- One at a time on the seed's transaction, whose connection runs one query at once.
    await tx
      .update(schema.request)
      .set({
        lastActivityAt: sql`greatest(${schema.request.lastActivityAt}, ${ratedAt.toISOString()}::timestamptz)`,
      })
      .where(eq(schema.request.id, requestId));
  }
}

/**
 * Adds what came by email: a request raised by email and confirmed by its
 * person, and the reply Avery sent by email to "Wrong address on invoices".
 * Only `via` marks them: the `incoming_mail` row a taken mail leaves, which
 * keeps a mailbox's message from being taken twice, has no mailbox here.
 *
 * @param tx - The seed's transaction.
 * @param people - The seeded people.
 * @param companies - The seeded companies.
 * @param firstNumber - The number the new request gets.
 */
async function seedMail(
  tx: DatabaseTransaction,
  people: ExtrasPeople,
  companies: ExtrasCompanies,
  firstNumber: number,
): Promise<void> {
  await storeRequests(
    tx,
    [
      {
        companyId: companies.alpha,
        title: 'Calendar invitations show the wrong time',
        description:
          'Invitations that come from the shared calendar show the time one hour too early on our phones.',
        type: 'support',
        priority: 'normal',
        raisedBy: { id: people.alphaClient, side: 'company' },
        at: new Date(Date.now() - 2 * HOUR),
      },
    ],
    firstNumber,
  );
  await tx
    .update(schema.request)
    .set({ via: 'email' })
    .where(eq(schema.request.title, 'Calendar invitations show the wrong time'));
  const invoices = firstRow(
    await tx
      .select({ id: schema.request.id })
      .from(schema.request)
      .where(eq(schema.request.title, RELATED_TITLE)),
    'the invoices request',
  );
  await tx
    .update(schema.requestEntry)
    .set({ via: 'email' })
    .where(
      and(
        eq(schema.requestEntry.requestId, invoices.id),
        eq(schema.requestEntry.kind, 'comment'),
        eq(schema.requestEntry.authorId, people.alphaAdmin),
        like(schema.requestEntry.body, 'The PDF is right now%'),
      ),
    );
}

/**
 * Seeds the extras: saved replies, a link and merges, ratings and what came
 * by email, with the deadlines of the requests it adds. Runs after the sample
 * requests, the SLAs, tags and custom fields.
 *
 * @param tx - The seed's transaction.
 * @param people - The seeded people.
 * @param companies - The seeded companies.
 */
export default async function seedRequestExtras(
  tx: DatabaseTransaction,
  people: ExtrasPeople,
  companies: ExtrasCompanies,
): Promise<void> {
  await seedSavedReplies(tx, people.admin);
  const [last] = await tx.select({ number: max(schema.request.number) }).from(schema.request);
  const firstNumber = (last?.number ?? 0) + 1;
  const added = await seedLinks(tx, people, companies, firstNumber);
  await seedMail(tx, people, companies, firstNumber + added);
  await seedRatings(tx, people, companies);
  await seedNote(tx, people.manager);
  await seedDeletedVersion(tx, people.support);
  // The deadlines of the requests added here, as the app works them out when a request is raised
  // or its status changes (the merged duplicate's end with it): the SLAs are seeded by now.
  const newRequests = await tx
    .select({ id: schema.request.id })
    .from(schema.request)
    .where(gte(schema.request.number, firstNumber));
  for (const { id } of newRequests) {
    // eslint-disable-next-line no-await-in-loop -- One transaction: each request after the other.
    await syncDeadlines(tx, id);
  }
}
