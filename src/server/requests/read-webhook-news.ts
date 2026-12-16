/**
 * @file What a webhook is told about a request: the news one tick queued for
 * it, read when it's sent, the way an email about a request is
 * (`readRequestUpdate`, decision 0031). The queued news holds IDs only; here
 * they become the request as it is now and each event in order, with people
 * by the names the request's page gives them (their own, or their side's
 * once the account is gone) and the people a text mentions by name. Never an
 * email address or a user ID, and never who did something while signed in as
 * someone else (decision 0028): a webhook isn't one of the readers who may
 * know. Webhooks are the staff's (decision 0046), so internal notes and
 * priorities are in it, for the webhooks that chose them, and so are internal
 * requests, which have no company (decision 0048). A webhook that didn't
 * choose changes of priority (`details`) isn't told the request's priority
 * either: priorities are only for the staff, and such a webhook may send to a
 * place the company reads. Logged time (decision 0066) is told only in its
 * own events, to the webhooks that chose it, as the change left it, with
 * every detail the staff see of it; while logging time is turned off,
 * nothing about it is told. Tags (decision 0073) are only for the staff too:
 * a webhook that chose them hears of each one put on or taken off, by the
 * tag's name as it is now, and gets the request's tags with it; every other
 * webhook learns nothing of them. Custom fields (decision 0078) are told the
 * same way: a webhook that chose them hears of every field filled in,
 * changed or cleared, the staff's own fields too, with typed values and
 * options by their names as they are now, and gets the request's fields
 * with it; every other webhook learns nothing of them. Links between
 * requests (decision 0077) are the staff's too: only a webhook that chose
 * them hears of each link made or removed, with the other request's number
 * and title as they are now.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Database, DatabaseOrTransaction } from '@/db';
import {
  company,
  request,
  requestEntry,
  requestField,
  requestMention,
  requestRating,
  requestTimeVersion,
  tag,
  user,
} from '@/db/schema';
import { visibleName } from '@/lib/display-name';
import { isTimeRounding, type TimeRounding } from '@/lib/hours';
import {
  entryAnchor,
  type FieldKind,
  type FieldValue,
  formatRequestNumber,
  isRequestPriority,
  isRequestStatus,
  isLinkChange,
  isMergeSide,
  isTagChange,
  isTimeChange,
  nameStoredMentions,
  parseCanonicalFieldValue,
  parseRatingStars,
  type RatingStars,
  requestPathAt,
  type RequestPriority,
  type RequestSide,
  type RequestStatus,
  type LinkChange,
  type RequestTextFormat,
  type TagChange,
  type TimeChange,
  type EntryVia,
} from '@/lib/requests';
import { type DeadlineKind, isDeadlineKind } from '@/lib/slas';
import { WEBHOOK_EVENT_OF_ENTRY, type WebhookEvent } from '@/lib/webhooks';

import { readHoursSettings } from '../hours';
import getRequestPrefix from '../people/request-prefix';
import getStaffName from '../people/staff-name';
import { readRatingsEnabled } from './ratings-setting';
import { fieldOptionNames, requestFieldsForWebhooks } from './request-fields';
import { tagsOnRequest } from './tags';
import { requestTypeNames } from './types';

/** One piece of news queued for a webhook: what happened, and the entry it's about. */
export interface QueuedWebhookNews {
  /** What happened. */
  event: WebhookEvent;
  /** The entry of the request's history it's about; `null` for the request being raised. */
  entryId: string | null;
}

/** Someone as the request's page names them. */
export interface WebhookPerson {
  /** Their name, or their side's once the account is gone. */
  name: string;
  /** The side they acted as. */
  side: RequestSide;
}

/** A text of the request, with the people it mentions as "@" and their name. */
export interface WebhookText {
  /** The format it's written in. */
  format: RequestTextFormat;
  /** The text. */
  text: string;
}

/** A request type, by its key and its name. */
export interface WebhookRequestType {
  /** The key, which never changes. */
  key: string;
  /** Its name. */
  name: string;
}

/** Another request a link is about, as it is now. */
export interface WebhookLinkedRequest {
  /** Its ID. */
  id: string;
  /** Its number. */
  number: number;
  /** Its number as people see it, e.g. "AD-12". */
  reference: string;
  /** Its title. */
  title: string;
}

/** A tag, by its key and its name as it is now. */
export interface WebhookTag {
  /** The key, which never changes. */
  key: string;
  /** Its name. */
  name: string;
}

/** An option of a choice field, by its key and its name as it is now. */
export interface WebhookFieldChoice {
  /** The key, which never changes. */
  key: string;
  /** Its name. */
  name: string;
}

/**
 * A custom field's value as webhooks are told it, by the field's kind: a
 * text, a number in its written form (`fieldNumber`; the JSON body holds it
 * as a number, with every digit), a day as `YYYY-MM-DD`, `true` or `false`,
 * or the chosen options in the field's order; `null` when it isn't filled
 * in.
 */
export type WebhookFieldValue = string | boolean | WebhookFieldChoice[] | null;

/** A custom field a change is about, as it is now (decision 0078). */
export interface WebhookField {
  /** The key, which never changes. */
  key: string;
  /** Its name. */
  name: string;
  /** Its kind, which never changes. */
  kind: FieldKind;
  /** Whether only the staff fill it in and see it. */
  staffOnly: boolean;
}

/** A request's custom field as it is now, with the kind that says how to read its value. */
export interface WebhookFieldNow {
  /** The field's kind. */
  kind: FieldKind;
  /** The request's value for it. */
  value: WebhookFieldValue;
}

/**
 * Logged time as a change left it (its version), with every detail the
 * staff see of it (decision 0066).
 */
export interface WebhookTime {
  /** The logged time's ID, the same through all its changes. */
  id: string;
  /** Its version after the change, from 1: a receiver keeps the highest. */
  version: number;
  /** The staff member who worked it, by name, or `null` once their account is gone. */
  worker: string | null;
  /** The day it was worked, `YYYY-MM-DD`, in Adiutor's default time zone. */
  day: string;
  /** The time as it was typed, in minutes. */
  minutes: number;
  /** What it's rounded up to, in minutes: as Settings said when it was logged. */
  rounding: TimeRounding;
  /** The time it counts as, rounded up, in minutes. */
  roundedMinutes: number;
  /** Whether it counts against the company's reserved hours: never on an internal request. */
  counts: boolean;
  /** Whether the company sees it although it doesn't count. */
  shown: boolean;
  /** What was done. */
  description: string;
}

/** What one event says, as of when it happened, in the order of the request's history. */
export type WebhookNewsEvent = WebhookEventDetails & {
  /**
   * How it came, when it wasn't made on Adiutor's pages (`ENTRY_VIA`): `email` or `api`
   * (decision 0082); `null` for a change made on a page or by Adiutor itself.
   */
  via: EntryVia | null;
};

/** What each kind of event says, apart from how it came. */
type WebhookEventDetails =
  | {
      /** The request was raised. */
      type: 'raised';
      /** The request's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who raised it. */
      by: WebhookPerson;
      /** Its description. */
      text: WebhookText;
    }
  | {
      /** Someone replied, or (`note`) wrote an internal note. */
      type: 'reply' | 'note';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** What they wrote, as it is now. */
      text: WebhookText;
    }
  | {
      /** Someone changed the status. */
      type: 'status';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** The status it had. */
      from: RequestStatus;
      /** The status it got. */
      to: RequestStatus;
    }
  | {
      /** Someone assigned a staff member to the request, or removed one. */
      type: 'assignee';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** Whether the staff member was assigned or removed. */
      change: 'assigned' | 'unassigned';
      /** The staff member's name, or `null` once their account is gone. */
      person: string | null;
    }
  | {
      /** Someone changed the title, the type or the priority. */
      type: 'details';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** Which. */
      field: 'title';
      /** The title it had. */
      from: string;
      /** The title it got. */
      to: string;
    }
  | {
      /** See above. */
      type: 'details';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** Which. */
      field: 'type';
      /** The type it had. */
      from: WebhookRequestType;
      /** The type it got. */
      to: WebhookRequestType;
    }
  | {
      /** See above. */
      type: 'details';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** Which. */
      field: 'priority';
      /** The priority it had. */
      from: RequestPriority;
      /** The priority it got. */
      to: RequestPriority;
    }
  | {
      /** One of the request's SLA deadlines passed (decision 0061): nobody did it, so no `by`. */
      type: 'deadline';
      /** The entry's ID. */
      id: string;
      /** When it was noted. */
      at: Date;
      /** Which deadline. */
      deadline: DeadlineKind;
    }
  | {
      /** Someone logged, changed or removed time on the request (decision 0066). */
      type: 'time';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who: always someone on the staff's side. */
      by: WebhookPerson;
      /** What happened to the time. */
      change: TimeChange;
      /** The time as the change left it; for a removal, as it was when it was removed. */
      time: WebhookTime;
    }
  | {
      /** Someone put a tag on the request or took one off (decision 0073). */
      type: 'tags';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who: always someone on the staff's side. */
      by: WebhookPerson;
      /** Whether the tag was put on or taken off. */
      change: TagChange;
      /** The tag, by its name as it is now. */
      tag: WebhookTag;
    }
  | {
      /** Someone filled in, changed or cleared one of the request's custom fields (decision 0078). */
      type: 'fields';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who. */
      by: WebhookPerson;
      /** The field, as it is now. */
      field: WebhookField;
      /** What it was; `null` when it wasn't filled in. */
      from: WebhookFieldValue;
      /** What it became; `null` when it was cleared. */
      to: WebhookFieldValue;
    }
  | {
      /**
       * Someone linked the request to another one, or removed their link, or merged one of the
       * two into the other as a duplicate (decision 0077).
       */
      type: 'links';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who: always someone on the staff's side. */
      by: WebhookPerson;
      /**
       * Whether the two were linked or unlinked, or this request was merged into the other
       * (`merged_into`) or the other into it (`merged_from`).
       */
      change: LinkChange | 'merged_into' | 'merged_from';
      /** The other request, as it is now; `null` once it's gone (deleted with its company). */
      request: WebhookLinkedRequest | null;
    }
  | {
      /** Someone at the company rated the request, or changed its rating (decision 0079). */
      type: 'ratings';
      /** The entry's ID. */
      id: string;
      /** When. */
      at: Date;
      /** Who: always someone on the company's side. */
      by: WebhookPerson;
      /** The stars it gave, from one to five. */
      stars: RatingStars;
      /** The stars it replaced; `null` for the request's first rating. */
      previous: RatingStars | null;
      /** The rating's comment as it is now; `null` without one. */
      comment: string | null;
    };

/** What a webhook is told about a request. */
export interface WebhookNews {
  /** The request, as it is now. */
  request: {
    /** Its ID. */
    id: string;
    /** Its number. */
    number: number;
    /** Its number as people see it, e.g. "AD-142". */
    reference: string;
    /** Its title. */
    title: string;
    /** Its status. */
    status: RequestStatus;
    /** Its type. */
    type: WebhookRequestType;
    /**
     * Its priority, only for a webhook that chose changes of priority
     * (`details`); left out for every other, since priorities are only for
     * the staff (decision 0046).
     */
    priority?: RequestPriority;
    /**
     * Its tags as they are now, sorted by name, only for a webhook that
     * chose tags (`tags`); left out for every other, since tags are only for
     * the staff (decision 0073).
     */
    tags?: WebhookTag[];
    /**
     * Its active custom fields as they are now, by key, only for a webhook
     * that chose fields (`fields`); left out for every other, since the
     * staff's own fields are only for the staff (decision 0078).
     */
    fields?: Record<string, WebhookFieldNow>;
    /** Its company; `null` for an internal request, which has none (decision 0048). */
    company: { id: string; name: string } | null;
    /**
     * The path of its page, opened at the first event that has a place
     * there (`/requests/AD-142?entry=<ID>#entry-<ID>`); never a link that signs
     * anyone in.
     */
    path: string;
    /** When it was raised. */
    raisedAt: Date;
    /** When it last changed for everyone who reads it. */
    lastActivityAt: Date;
  };
  /** What happened, in the order of the request's history. */
  events: WebhookNewsEvent[];
}

/**
 * Loads a request's rating as it is now, for news of ratings: `null` while
 * ratings are off, so nothing about them is told then, or once it has none.
 *
 * @param db - The database.
 * @param requestId - The request.
 * @returns Its comment, or `null`.
 */
async function loadRating(
  db: DatabaseOrTransaction,
  requestId: string,
): Promise<{ comment: string | null } | null> {
  if (!(await readRatingsEnabled(db))) {
    return null;
  }
  const [found] = await db
    .select({ comment: requestRating.comment })
    .from(requestRating)
    .where(eq(requestRating.requestId, requestId));
  return found ?? null;
}

/**
 * Loads the request news is about, with its company (none for an internal
 * request) and who raised it.
 *
 * @param db - Database client.
 * @param requestId - The request.
 * @returns The request, or `undefined` when it's gone.
 */
async function loadRequest(db: DatabaseOrTransaction, requestId: string) {
  const [found] = await db
    .select({
      id: request.id,
      number: request.number,
      title: request.title,
      description: request.description,
      descriptionFormat: request.descriptionFormat,
      type: request.type,
      priority: request.priority,
      status: request.status,
      companyId: request.companyId,
      companyName: company.name,
      createdAt: request.createdAt,
      lastActivityAt: request.lastActivityAt,
      createdByName: user.name,
      createdBySide: request.createdBySide,
      via: request.via,
    })
    .from(request)
    .leftJoin(company, eq(request.companyId, company.id))
    .leftJoin(user, eq(request.createdBy, user.id))
    .where(eq(request.id, requestId));
  return found;
}

/** The staff member an assignment is about, apart from its author. */
const subject = alias(user, 'subject');

/** The other request a `link` entry is about, apart from the request itself. */
const related = alias(request, 'related_request');

/**
 * Loads the entries news is about, with the names of their authors, of
 * whom an assignment is about, of the tag a change of tags is about, of
 * the field a change of a field is about and of the other request a change
 * of links is about.
 *
 * @param db - Database client.
 * @param requestId - The request.
 * @param entryIds - The entries.
 * @returns Their rows, in no order; none that's gone.
 */
function loadEntries(db: DatabaseOrTransaction, requestId: string, entryIds: readonly string[]) {
  return entryIds.length === 0
    ? []
    : db
        .select({
          id: requestEntry.id,
          kind: requestEntry.kind,
          body: requestEntry.body,
          bodyFormat: requestEntry.bodyFormat,
          from: requestEntry.fromValue,
          to: requestEntry.toValue,
          authorName: user.name,
          authorSide: requestEntry.authorSide,
          via: requestEntry.via,
          subjectName: subject.name,
          tagKey: tag.key,
          tagName: tag.name,
          fieldId: requestField.id,
          fieldKey: requestField.key,
          fieldName: requestField.name,
          fieldKind: requestField.kind,
          fieldFilledBy: requestField.filledBy,
          related: { id: related.id, number: related.number, title: related.title },
          createdAt: requestEntry.createdAt,
        })
        .from(requestEntry)
        .leftJoin(user, eq(requestEntry.authorId, user.id))
        .leftJoin(subject, eq(requestEntry.subjectUserId, subject.id))
        .leftJoin(tag, eq(requestEntry.tagId, tag.id))
        .leftJoin(requestField, eq(requestEntry.fieldId, requestField.id))
        .leftJoin(related, eq(requestEntry.relatedRequestId, related.id))
        .where(and(eq(requestEntry.requestId, requestId), inArray(requestEntry.id, [...entryIds])));
}

/** The staff member who worked logged time, apart from the author of its change. */
const worker = alias(user, 'worker');

/**
 * Loads the logged time some `time` entries are about, as each change left
 * it (its version), with the name of who worked it.
 *
 * @param db - Database client.
 * @param entryIds - The `time` entries.
 * @returns Each entry's version of the time, by the entry's ID; none for an entry that's gone.
 */
async function loadTimeVersions(
  db: DatabaseOrTransaction,
  entryIds: readonly string[],
): Promise<Map<string, WebhookTime>> {
  if (entryIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({
      entryId: requestTimeVersion.entryId,
      timeId: requestTimeVersion.timeId,
      version: requestTimeVersion.version,
      workerName: worker.name,
      day: requestTimeVersion.workedOn,
      minutes: requestTimeVersion.minutes,
      rounding: requestTimeVersion.rounding,
      roundedMinutes: requestTimeVersion.roundedMinutes,
      counts: requestTimeVersion.counts,
      shown: requestTimeVersion.shown,
      description: requestTimeVersion.description,
    })
    .from(requestTimeVersion)
    .leftJoin(worker, eq(requestTimeVersion.userId, worker.id))
    .where(inArray(requestTimeVersion.entryId, [...entryIds]));
  return new Map(
    rows.flatMap(({ entryId, timeId, workerName, rounding, ...time }) =>
      // The database's check allows only the known roundings.
      isTimeRounding(rounding)
        ? [[entryId, { id: timeId, worker: visibleName(workerName), rounding, ...time }]]
        : [],
    ),
  );
}

/**
 * Loads the names of the people the request's texts mention.
 *
 * @param db - Database client.
 * @param requestId - The request.
 * @param sideNames - The names that stand in for someone whose account is gone.
 * @returns Each mention's name, by the ID its marker holds.
 */
async function loadMentionNames(
  db: DatabaseOrTransaction,
  requestId: string,
  sideNames: Record<RequestSide, string>,
): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: requestMention.id, side: requestMention.side, name: user.name })
    .from(requestMention)
    .leftJoin(user, eq(requestMention.userId, user.id))
    .where(eq(requestMention.requestId, requestId));
  return new Map(rows.map(({ id, side, name }) => [id, visibleName(name) ?? sideNames[side]]));
}

/**
 * A field's value as webhooks are told it, from what an entry holds or the
 * request has.
 *
 * @param value - The value, or `null` when it isn't filled in.
 * @param optionNames - For a choice, its options' names by key.
 * @returns The value to tell.
 */
function webhookFieldValue(
  value: FieldValue | null,
  optionNames: ReadonlyMap<string, string> | undefined,
): WebhookFieldValue {
  if (value === null) {
    return null;
  }
  if (value.kind === 'choice') {
    return value.value.map((key) => ({ key, name: optionNames?.get(key) ?? key }));
  }
  return value.value;
}

/**
 * A field's value from its written form in an entry (`canonicalFieldValue`),
 * as webhooks are told it.
 *
 * @param kind - The field's kind.
 * @param written - The written form, or `null` when it wasn't filled in.
 * @param optionNames - For a choice, its options' names by key.
 * @returns The value to tell.
 */
function writtenFieldValue(
  kind: FieldKind,
  written: string | null,
  optionNames: ReadonlyMap<string, string> | undefined,
): WebhookFieldValue {
  return webhookFieldValue(
    written === null ? null : parseCanonicalFieldValue(kind, written),
    optionNames,
  );
}

/**
 * Reads what a webhook is told about a request, as it is now: the request,
 * and the events of its queued news in the order of the request's history.
 * News that's no longer there is left out: an entry that's gone, or one
 * that isn't the event it was queued as, and logged time while logging time
 * is turned off. The request's priority is told only to a webhook that
 * chose the event a change of priority is (`details`), the same webhooks
 * that hear of those changes, its tags only to one that chose tags, and its
 * fields only to one that chose fields.
 *
 * @param db - The database's pool, never a transaction: its reads run side by side.
 * @param requestId - The request.
 * @param news - The webhook's queued news about it.
 * @param chosen - The events the webhook chose, as they are now.
 * @returns What to tell, or `null` when the request is gone or nothing is left.
 */
export async function readWebhookNews(
  db: Database,
  requestId: string,
  news: readonly QueuedWebhookNews[],
  chosen: readonly WebhookEvent[],
): Promise<WebhookNews | null> {
  const found = await loadRequest(db, requestId);
  if (!found || !isRequestStatus(found.status)) {
    return null;
  }
  const entryIds = [...new Set(news.flatMap(({ entryId }) => (entryId ? [entryId] : [])))];
  const tagsChosen = chosen.includes(WEBHOOK_EVENT_OF_ENTRY.tags);
  const fieldsChosen = chosen.includes(WEBHOOK_EVENT_OF_ENTRY.field);
  const [entries, staffName, prefix, typeNames, hoursOn, rating, tags, fields] = await Promise.all([
    loadEntries(db, requestId, entryIds),
    getStaffName(db),
    getRequestPrefix(db),
    requestTypeNames(db),
    // Only news of logged time needs to know: while it's off, nothing about it is told.
    news.some(({ event }) => event === 'time')
      ? readHoursSettings(db).then(({ enabled }) => enabled)
      : false,
    // Only news of ratings needs the rating, and only while ratings are on.
    news.some(({ event }) => event === 'ratings') ? loadRating(db, requestId) : null,
    // Only for the staff: a webhook gets the request's tags only by choosing them.
    tagsChosen ? tagsOnRequest(db, requestId) : undefined,
    // The staff's own fields are only for the staff: a webhook gets them only by choosing fields.
    fieldsChosen ? requestFieldsForWebhooks(db, requestId) : undefined,
  ]);
  // An internal request has nobody on the company's side to name.
  const sideNames: Record<RequestSide, string> = {
    company: found.companyName ?? staffName,
    staff: staffName,
  };
  const mentionNames = await loadMentionNames(db, requestId, sideNames);
  /**
   * A text with the people it mentions named, so no marker (and no row ID) is left in it.
   *
   * @param text - The text, as it's stored.
   * @param format - Its format.
   * @returns The text to send.
   */
  const named = (text: string, format: RequestTextFormat): WebhookText => ({
    format,
    text: nameStoredMentions(text, (id) => mentionNames.get(id) ?? sideNames.staff),
  });
  /**
   * A type by its key and name.
   *
   * @param key - The type's key.
   * @returns The type.
   */
  const typeOf = (key: string): WebhookRequestType => ({ key, name: typeNames.get(key) ?? key });
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const raised = news.some(({ event, entryId }) => event === 'raised' && entryId === null);
  const told = entryIds
    .flatMap((id) => {
      const entry = byId.get(id);
      return entry &&
        (entry.kind !== 'time' || hoursOn) &&
        (entry.kind !== 'rating' || rating !== null) &&
        news.some(
          (piece) => piece.entryId === id && piece.event === WEBHOOK_EVENT_OF_ENTRY[entry.kind],
        )
        ? [entry]
        : [];
    })
    // Entry IDs are time-ordered: this is the order of the request's history.
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const [times, optionNames] = await Promise.all([
    loadTimeVersions(
      db,
      told.flatMap(({ id, kind }) => (kind === 'time' ? [id] : [])),
    ),
    fieldOptionNames(db, [
      ...new Set(
        told.flatMap(({ fieldId, fieldKind }) =>
          fieldId !== null && fieldKind === 'choice' ? [fieldId] : [],
        ),
      ),
    ]),
  ]);
  const events: WebhookNewsEvent[] = [
    ...(raised
      ? [
          {
            type: 'raised' as const,
            id: found.id,
            at: found.createdAt,
            by: {
              name: visibleName(found.createdByName) ?? sideNames[found.createdBySide],
              side: found.createdBySide,
            },
            text: named(found.description, found.descriptionFormat),
            via: found.via,
          },
        ]
      : []),
    ...told.flatMap((entry): WebhookNewsEvent[] => {
      const base = {
        id: entry.id,
        at: entry.createdAt,
        by: {
          name: visibleName(entry.authorName) ?? sideNames[entry.authorSide],
          side: entry.authorSide,
        },
        via: entry.via,
      };
      const { from, to } = entry;
      switch (entry.kind) {
        case 'comment':
        case 'note':
          return entry.body === null
            ? []
            : [
                {
                  ...base,
                  type: entry.kind === 'comment' ? 'reply' : 'note',
                  text: named(entry.body, entry.bodyFormat),
                },
              ];
        case 'status':
          return isRequestStatus(from) && isRequestStatus(to)
            ? [{ ...base, type: 'status', from, to }]
            : [];
        case 'assignee':
          return [
            {
              ...base,
              type: 'assignee',
              change: to === 'unassigned' ? 'unassigned' : 'assigned',
              person: visibleName(entry.subjectName),
            },
          ];
        case 'title':
          return [{ ...base, type: 'details', field: 'title', from: from ?? '', to: to ?? '' }];
        case 'type':
          return from !== null && to !== null
            ? [{ ...base, type: 'details', field: 'type', from: typeOf(from), to: typeOf(to) }]
            : [];
        case 'priority':
          return isRequestPriority(from) && isRequestPriority(to)
            ? [{ ...base, type: 'details', field: 'priority', from, to }]
            : [];
        case 'deadline':
          return isDeadlineKind(to)
            ? [{ type: 'deadline', id: entry.id, at: entry.createdAt, deadline: to, via: null }]
            : [];
        case 'time': {
          const time = times.get(entry.id);
          return time && isTimeChange(to) ? [{ ...base, type: 'time', change: to, time }] : [];
        }
        case 'tags':
          return entry.tagKey !== null && entry.tagName !== null && isTagChange(to)
            ? [
                {
                  ...base,
                  type: 'tags',
                  change: to,
                  tag: { key: entry.tagKey, name: entry.tagName },
                },
              ]
            : [];
        case 'field':
        case 'staff_field': {
          if (
            entry.fieldId === null ||
            entry.fieldKey === null ||
            entry.fieldName === null ||
            entry.fieldKind === null
          ) {
            return [];
          }
          const names = optionNames.get(entry.fieldId);
          return [
            {
              ...base,
              type: 'fields',
              field: {
                key: entry.fieldKey,
                name: entry.fieldName,
                kind: entry.fieldKind,
                staffOnly: entry.fieldFilledBy === 'staff',
              },
              from: writtenFieldValue(entry.fieldKind, from, names),
              to: writtenFieldValue(entry.fieldKind, to, names),
            },
          ];
        }
        case 'link':
          return isLinkChange(to)
            ? [
                {
                  ...base,
                  type: 'links',
                  change: to,
                  request: entry.related && {
                    ...entry.related,
                    reference: formatRequestNumber(prefix, entry.related.number),
                  },
                },
              ]
            : [];
        case 'merge':
          return isMergeSide(to)
            ? [
                {
                  ...base,
                  type: 'links',
                  change: to === 'into' ? 'merged_into' : 'merged_from',
                  request: entry.related && {
                    ...entry.related,
                    reference: formatRequestNumber(prefix, entry.related.number),
                  },
                },
              ]
            : [];
        case 'rating': {
          const stars = parseRatingStars(to);
          return stars === null
            ? []
            : [
                {
                  ...base,
                  type: 'ratings',
                  stars,
                  previous: parseRatingStars(from),
                  comment: rating?.comment ?? null,
                },
              ];
        }
        default:
          return [];
      }
    }),
  ];
  if (events.length === 0) {
    return null;
  }
  const [firstEntry] = told;
  const reference = formatRequestNumber(prefix, found.number);
  return {
    request: {
      id: found.id,
      number: found.number,
      reference,
      title: found.title,
      status: found.status,
      type: typeOf(found.type),
      // Only for the staff: a webhook gets it only by choosing changes of title, type and priority.
      ...(chosen.includes(WEBHOOK_EVENT_OF_ENTRY.priority) ? { priority: found.priority } : {}),
      ...(tags ? { tags: tags.map(({ key, name }) => ({ key, name })) } : {}),
      ...(fields
        ? {
            fields: Object.fromEntries(
              fields.map(({ key, kind, value, optionNames: names }) => [
                key,
                { kind, value: webhookFieldValue(value, names) },
              ]),
            ),
          }
        : {}),
      company:
        found.companyId === null || found.companyName === null
          ? null
          : { id: found.companyId, name: found.companyName },
      path: requestPathAt(reference, firstEntry ? entryAnchor(firstEntry.id) : null),
      raisedAt: found.createdAt,
      lastActivityAt: found.lastActivityAt,
    },
    events,
  };
}
