/**
 * @file A request's conversation as its reader reads it: the entries of its
 * history they're shown (the groups of their saved activity view, never one
 * they aren't offered, and nothing only the staff see unless they're staff),
 * a chunk at a time, newest first, down to an entry a link points at; and
 * each entry as they see it. Part of reading one request (`getRequest` in
 * `detail.ts`); the entries' texts are in `detail-texts.ts`.
 */
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { request, requestEntry, requestField, requestTimeVersion, tag, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import {
  type ActivityView,
  activityKinds,
  effectiveActivityGroups,
  type FieldKind,
  mayEditNote,
  mayEditReply,
  type EntryVia,
  type RequestEntryKind,
  STAFF_ONLY_ENTRY_KINDS,
  type TagTone,
  FIELD_CHOICE_SEPARATOR,
} from '@/lib/requests';
import { idSchema } from '@/lib/validation';

import type { ServiceContext } from '../context';
import { type RequestPerson, requestPerson } from './access';
import {
  type PageReader,
  signedInAsMark,
  type SignedInAsMark,
  signedInAsStaff,
} from './detail-reader';
import { editCountOf, type PageContext, requestText, type RequestText } from './detail-texts';

/** The account an `assignee` entry is about, joined next to its author's. */
const subjectUser = alias(user, 'subject_user');

/** The staff member who worked the time a `time` entry is about, joined next to its author's. */
const timeWorker = alias(user, 'entry_time_worker');

/** The other request a `link` entry is about, joined next to the entry. */
const relatedRequest = alias(request, 'entry_related_request');

/** How many entries of a request's history are loaded at a time: the latest ones first. */
export const THREAD_CHUNK = 50;

/** How many earlier chunks a reader can add to the latest one. */
export const MAX_EARLIER_CHUNKS = 19;

/** One entry of a request's history, as its readers see it. */
export interface RequestEntryView {
  /** The entry's ID. */
  id: string;
  /**
   * What it is: a reply, an internal note (only ever for the staff), a change
   * of the status, title, type or priority, someone assigned or removed
   * (`assignee`), a tag added or removed (`tags`, only ever for the staff), a custom field's
   * value changed (`field`, and `staff_field` only ever for the staff), or a link to another
   * request made or removed (`link`, only ever for the staff).
   */
  kind: RequestEntryKind;
  /** Who wrote or changed it. */
  author: RequestPerson;
  /** That it was done while signed in as `author`, for the readers who may know. */
  signedInAs?: SignedInAsMark;
  /** When. */
  createdAt: Date;
  /** A reply's or a note's text; `null` for a change. */
  body: RequestText | null;
  /** How a reply or note came when it wasn't written on the page (by email); `null` otherwise. */
  via: EntryVia | null;
  /**
   * What a change replaced, or `null`. For a `type` entry, the type's name; for a change of a
   * field, always `null`: its values are in `field`.
   */
  from: string | null;
  /**
   * What a change set; `null` for a reply. For a `type` entry, the type's
   * name; for an `assignee` entry, whether its subject was assigned or
   * removed (`ASSIGNMENT_CHANGES`).
   */
  to: string | null;
  /**
   * Who an `assignee` entry is about, on the staff's side (without a name
   * once their account is gone); `null` for every other kind.
   */
  subject: RequestPerson | null;
  /**
   * Whether an `assignee` entry's subject made it themselves: assigned
   * themselves, or removed themselves. Worked out here, where the IDs are,
   * since readers at the company get none.
   */
  subjectIsAuthor: boolean;
  /**
   * The logged time a `time` entry is about, as the change left it (its version), for the staff
   * who read it; `null` for every other kind.
   */
  time: EntryTimeView | null;
  /**
   * The tag a `tags` entry is about, as it's called now (decision 0073), for the staff who read
   * it; `null` for every other kind. Its `to` says whether it was added or removed.
   */
  tag: EntryTagView | null;
  /**
   * The custom field a `field` or `staff_field` entry is about, as it's called now, with what
   * it was and what it became (decision 0078); `null` for every other kind.
   */
  field: EntryFieldView | null;
  /**
   * The other request a `link` or `merge` entry is about (decision 0077), as it is now; `null`
   * for every other kind, and once that request is gone (deleted with its company). Its `to`
   * says whether it was linked or unlinked, or which side of the merge this request was.
   */
  related: EntryRelatedView | null;
}

/**
 * A change of a custom field's value, as the history tells it. The field
 * and its options are named as they are now: neither is ever deleted.
 */
export interface EntryFieldView {
  /** The field's name now. */
  name: string;
  /** Its kind. */
  kind: FieldKind;
  /** Whether it was filled in where it wasn't, changed, or cleared. */
  change: 'filled' | 'changed' | 'cleared';
  /**
   * What it was, or `null` when it wasn't filled in: a text, a number or a day in its written
   * form, `true` or `false`. Always `null` for a long text, which the history only says changed.
   */
  from: string | null;
  /** What it became, like {@link from}; `null` when it was cleared. */
  to: string | null;
  /** For a choice, the names of the options it was, in their order; empty otherwise. */
  fromChoices: string[];
  /** For a choice, the names of the options it became, in their order; empty otherwise. */
  toChoices: string[];
}

/** The other request an entry is about, as it is now. */
export interface EntryRelatedView {
  /** Its number. */
  number: number;
  /** Its title now. */
  title: string;
  /**
   * Its company's ID, or `null` for an internal request, for readers who see what's internal (the
   * staff) only: the staff's copy of a company's data names a request of another company by its
   * number only (decision 0103). Left out for everyone else.
   */
  companyId?: string | null;
}

/** The tag a `tags` entry is about, as it is now: tags are never deleted. */
export interface EntryTagView {
  /** Its name now. */
  name: string;
  /** Its tone now. */
  tone: TagTone;
}

/** The logged time a `time` entry is about, as the change left it. */
export interface EntryTimeView {
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The time it counts as, rounded up, in minutes. */
  roundedMinutes: number;
  /** Whether it counts. */
  counts: boolean;
  /** Who worked it, on the staff's side (without a name once their account is gone). */
  worker: RequestPerson;
  /** Whether whoever made the change worked it themselves. */
  workerIsAuthor: boolean;
}

/**
 * How many earlier chunks of a conversation it takes to reach the entry a
 * link points at: its place among the entries the reader is shown, newest
 * first, in chunks of {@link THREAD_CHUNK}. Only an entry the reader is
 * shown counts, by the same condition as the entries themselves: for any
 * other ID (another request's entry, or an internal note for someone at the
 * company) it takes none.
 *
 * @param ctx - Service context.
 * @param shown - The condition for the entries the reader is shown, the linked one among them.
 * @param entryId - The linked entry's ID.
 * @returns How many earlier chunks it takes besides the latest one, not yet capped.
 */
async function chunksDownTo(
  ctx: ServiceContext,
  shown: SQL | undefined,
  entryId: string,
): Promise<number> {
  const counted = firstRow(
    await ctx.db
      .select({
        linked: count(sql`case when ${eq(requestEntry.id, entryId)} then 1 end`),
        newer: count(sql`case when ${gt(requestEntry.id, entryId)} then 1 end`),
      })
      .from(requestEntry)
      .where(and(shown, gte(requestEntry.id, entryId))),
    'the count of the entries down to the linked one',
  );
  return counted.linked > 0 ? Math.floor(counted.newer / THREAD_CHUNK) : 0;
}

/**
 * The names of the options a change of a choice field names, in their
 * order, from the keys it holds (`canonicalFieldValue`: joined with commas);
 * nothing for any other entry. Options are never deleted.
 *
 * @param keys - The entry's column of keys.
 * @returns The expression.
 */
function choiceNames(keys: typeof requestEntry.fromValue | typeof requestEntry.toValue) {
  return sql<string[] | null>`case when ${requestField.kind} = 'choice' then array(
    select o.name from request_field_option o
    where o.field_id = ${requestEntry.fieldId}
      and o.key = any(string_to_array(${keys}, ${FIELD_CHOICE_SEPARATOR}))
    order by o.position
  ) end`;
}

/**
 * Loads entries of a request's history, newest first, with who wrote or
 * changed each, who an `assignee` entry is about, the tag a `tags` entry
 * is about, the field a change of a field is about with the names of the
 * options it names, the other request a `link` entry is about, and the
 * staff member signed in as the author, if one was.
 *
 * @param ctx - Service context.
 * @param shown - The condition for the entries the reader is shown.
 * @param limit - How many to load.
 * @param from - Where to start: newest first, or oldest first after skipping some.
 * @returns The entries' rows.
 */
function loadEntries(
  ctx: ServiceContext,
  shown: SQL | undefined,
  limit: number,
  from: { oldestFirst: false } | { oldestFirst: true; offset: number } = { oldestFirst: false },
) {
  return ctx.db
    .select({
      id: requestEntry.id,
      kind: requestEntry.kind,
      authorSide: requestEntry.authorSide,
      createdAt: requestEntry.createdAt,
      body: requestEntry.body,
      bodyFormat: requestEntry.bodyFormat,
      editedAt: requestEntry.editedAt,
      // With the text, so the editor never pairs it with a count from after a later edit.
      edits: editCountOf(requestEntry.requestId, requestEntry.id),
      via: requestEntry.via,
      from: requestEntry.fromValue,
      to: requestEntry.toValue,
      author: { id: user.id, name: user.name },
      subject: { id: subjectUser.id, name: subjectUser.name },
      signedInAs: requestEntry.signedInAs,
      signedInAsStaff: { name: signedInAsStaff.name },
      timeVersion: {
        day: requestTimeVersion.workedOn,
        roundedMinutes: requestTimeVersion.roundedMinutes,
        counts: requestTimeVersion.counts,
      },
      timeWorker: { id: timeWorker.id, name: timeWorker.name },
      tag: { name: tag.name, tone: tag.tone },
      field: { name: requestField.name, kind: requestField.kind },
      fromChoices: choiceNames(requestEntry.fromValue),
      toChoices: choiceNames(requestEntry.toValue),
      related: {
        number: relatedRequest.number,
        title: relatedRequest.title,
        companyId: relatedRequest.companyId,
      },
    })
    .from(requestEntry)
    .leftJoin(user, eq(requestEntry.authorId, user.id))
    .leftJoin(subjectUser, eq(requestEntry.subjectUserId, subjectUser.id))
    .leftJoin(requestTimeVersion, eq(requestTimeVersion.entryId, requestEntry.id))
    .leftJoin(timeWorker, eq(timeWorker.id, requestTimeVersion.userId))
    .leftJoin(signedInAsStaff, eq(requestEntry.signedInAsStaffId, signedInAsStaff.id))
    .leftJoin(tag, eq(tag.id, requestEntry.tagId))
    .leftJoin(requestField, eq(requestField.id, requestEntry.fieldId))
    .leftJoin(relatedRequest, eq(relatedRequest.id, requestEntry.relatedRequestId))
    .where(shown)
    .orderBy(from.oldestFirst ? asc(requestEntry.id) : desc(requestEntry.id))
    .limit(limit)
    .offset(from.oldestFirst ? from.offset : 0);
}

/** An entry of a request's history, as {@link loadEntries} loads it. */
type EntryRow = Awaited<ReturnType<typeof loadEntries>>[number];

/** The part of a request's history its reader is shown. */
interface ShownThread {
  /** How the reader reads it, as their saved choice applies to them. */
  activity: ActivityView;
  /** The entries loaded: the latest of the groups shown, newest first. */
  latest: EntryRow[];
  /** How many entries of the groups shown there are in all. */
  total: number;
  /** How many earlier chunks are loaded besides the latest one. */
  earlierChunks: number;
}

/**
 * Loads the part of a request's history the reader is shown: the latest
 * {@link THREAD_CHUNK} entries of the groups they show (their saved activity
 * view, never a group they aren't offered), as many earlier chunks as asked
 * for or as reach the entry a link points at, and how many entries of those
 * groups there are in all.
 *
 * @param ctx - Service context.
 * @param requestId - The request.
 * @param reader - Who reads it.
 * @param saved - Their saved activity view (`readActivityView`).
 * @param options - What the page asks for (see `getRequest`).
 * @param options.earlier - How many earlier chunks to add.
 * @param options.entry - The ID of the entry a link points at.
 * @param options.withoutTime - Whether to leave out the changes of logged time: while logging
 *   time is turned off, nothing about it shows.
 * @param options.window - For the API (decision 0081): a page of every entry the reader may see,
 *   oldest first, whatever their saved view; `earlier` and `entry` are then ignored.
 * @param options.window.offset - How many entries to skip.
 * @param options.window.limit - How many to load.
 * @returns The entries shown, and how.
 */
export async function loadThread(
  ctx: ServiceContext,
  requestId: string,
  reader: PageReader,
  saved: ActivityView,
  options: {
    earlier?: number;
    entry?: string | null;
    withoutTime?: boolean;
    window?: { offset: number; limit: number };
  },
): Promise<ShownThread> {
  const { permissions, internal } = reader;
  const earlier = Number.isSafeInteger(options.earlier)
    ? Math.min(Math.max(options.earlier ?? 0, 0), MAX_EARLIER_CHUNKS)
    : 0;
  // The reader's choice, as it applies to them: never a group they aren't offered.
  const activity: ActivityView = {
    order: saved.order,
    groups: effectiveActivityGroups(saved.groups, permissions),
  };
  const kinds = activityKinds(activity.groups, permissions);
  const { window } = options;
  const linked = idSchema.safeParse(window ? null : options.entry);
  // What only the staff see (a change of priority, an internal note) is left out for everyone
  // else: of the entries, of the count of earlier ones, and of the texts' mentions and versions
  // (`ofShownText`). The reader's groups narrow the entries and the count further, never widen
  // them; the entry a link points at stays, within what the reader may see.
  const ofGroups = kinds ? inArray(requestEntry.kind, kinds) : undefined;
  const hidden: RequestEntryKind[] = [
    ...(internal ? [] : STAFF_ONLY_ENTRY_KINDS),
    ...(options.withoutTime ? ['time' as const] : []),
  ];
  const shown = and(
    eq(requestEntry.requestId, requestId),
    hidden.length > 0 ? notInArray(requestEntry.kind, hidden) : undefined,
    ofGroups && linked.success ? or(ofGroups, eq(requestEntry.id, linked.data)) : ofGroups,
  );
  // The earlier chunks shown: the ones asked for, or as many as reach the entry a link points at
  // when it's further back, so the conversation shows it without a gap. An entry further back than
  // every chunk a reader can add leaves them as asked: loading them all wouldn't reach it either.
  // Counted with the rest, and only then are the entries loaded.
  if (window) {
    const [counted, latest] = await Promise.all([
      ctx.db.select({ total: count() }).from(requestEntry).where(shown),
      loadEntries(ctx, shown, window.limit, { oldestFirst: true, offset: window.offset }),
    ]);
    return {
      activity,
      latest,
      total: firstRow(counted, 'the entry count').total,
      earlierChunks: 0,
    };
  }
  const shownEarlier = linked.success
    ? chunksDownTo(ctx, shown, linked.data).then((needed) =>
        needed <= MAX_EARLIER_CHUNKS ? Math.max(earlier, needed) : earlier,
      )
    : Promise.resolve(earlier);
  const [counted, earlierChunks, latest] = await Promise.all([
    ctx.db.select({ total: count() }).from(requestEntry).where(shown),
    shownEarlier,
    shownEarlier.then((chunks) => loadEntries(ctx, shown, THREAD_CHUNK * (chunks + 1))),
  ]);
  return { activity, latest, total: firstRow(counted, 'the entry count').total, earlierChunks };
}

/**
 * A change of a field as the history tells it: whether it was filled in,
 * changed or cleared, and its values, a long text's left out.
 *
 * @param field - The field, as it is now.
 * @param field.name - Its name.
 * @param field.kind - Its kind.
 * @param values - What the entry holds.
 * @param values.from - What it was, in its written form, or `null`.
 * @param values.to - What it became, in its written form, or `null`.
 * @param fromChoices - For a choice, the names of the options it was.
 * @param toChoices - For a choice, the names of the options it became.
 * @returns The change.
 */
function fieldChange(
  field: { name: string; kind: FieldKind },
  values: { from: string | null; to: string | null },
  fromChoices: string[] | null,
  toChoices: string[] | null,
): EntryFieldView {
  const { from, to } = values;
  const shown = field.kind !== 'long_text' && field.kind !== 'choice';
  let change: EntryFieldView['change'] = 'changed';
  if (from === null) {
    change = 'filled';
  } else if (to === null) {
    change = 'cleared';
  }
  return {
    name: field.name,
    kind: field.kind,
    change,
    from: shown ? from : null,
    to: shown ? to : null,
    fromChoices: from === null ? [] : (fromChoices ?? []),
    toChoices: to === null ? [] : (toChoices ?? []),
  };
}

/**
 * An entry of a request's history as its reader sees it: who did it (and,
 * for the readers who may know, whether they did it while signed in as its
 * author), its text, the types a type change names as they're called now,
 * who an assignment is about, the tag a change of tags is about and the
 * other request a change of links is about.
 *
 * @param page - What the page is built from.
 * @param row - The entry, as {@link loadEntries} loaded it.
 * @returns The entry.
 */
export function entryView(page: PageContext, row: EntryRow): RequestEntryView {
  const { reader, pictures, typeNames } = page;
  const {
    author,
    authorSide,
    body,
    bodyFormat,
    subject,
    editedAt,
    edits,
    signedInAs,
    signedInAsStaff: staff,
    timeVersion,
    timeWorker: worked,
    tag: tagged,
    field,
    fromChoices,
    toChoices,
    related,
    ...entry
  } = row;
  const aboutField = entry.kind === 'field' || entry.kind === 'staff_field';
  const mark = signedInAsMark(reader, { signedInAs, staff }, author?.id);
  const staffOnly = entry.kind === 'note';
  return {
    ...entry,
    ...(mark && { signedInAs: mark }),
    // A type change names the types as they're called now: a type is never deleted.
    ...(entry.kind === 'type' && {
      from: entry.from && (typeNames.get(entry.from) ?? entry.from),
      to: entry.to && (typeNames.get(entry.to) ?? entry.to),
    }),
    // A change of a field tells its values in `field`: a long text isn't sent at all.
    ...(aboutField && { from: null, to: null }),
    author: requestPerson(author ?? { id: null, name: null }, authorSide, reader.actor, pictures),
    body:
      body === null
        ? null
        : requestText(page, {
            entryId: entry.id,
            text: body,
            format: bodyFormat,
            editedAt,
            edits,
            mayEdit: (staffOnly ? mayEditNote : mayEditReply)(
              reader.permissions,
              page.found.status,
              author?.id === reader.actor.id,
            ),
            staffOnly,
          }),
    // An assignment's subject is always on the staff's side, also once their account is gone.
    subject:
      entry.kind === 'assignee'
        ? requestPerson(subject ?? { id: null, name: null }, 'staff', reader.actor, pictures)
        : null,
    subjectIsAuthor:
      entry.kind === 'assignee' && Boolean(subject?.id) && subject?.id === author?.id,
    // Every `time` entry has its version; the worker is always on the staff's side.
    time:
      entry.kind === 'time' && timeVersion
        ? {
            ...timeVersion,
            worker: requestPerson(
              worked ?? { id: null, name: null },
              'staff',
              reader.actor,
              pictures,
            ),
            workerIsAuthor: Boolean(worked?.id) && worked?.id === author?.id,
          }
        : null,
    // A `tags` entry always has its tag (a check of the database's); it's named as it is now.
    tag: entry.kind === 'tags' && tagged ? tagged : null,
    // A change of a field always has its field (a check of the database's).
    field: aboutField && field ? fieldChange(field, entry, fromChoices, toChoices) : null,
    // A `link` entry's other request may be gone, with its company: the page then says so.
    related:
      (entry.kind === 'link' || entry.kind === 'merge') && related
        ? {
            number: related.number,
            title: related.title,
            ...(reader.internal && { companyId: related.companyId }),
          }
        : null,
  };
}
