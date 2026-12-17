/**
 * @file One request as its readers see it: its details, who it's assigned
 * to, the company it's in (none for an internal request), what the reader may do with it, and its
 * conversation, filtered and ordered the way the reader reads it (their
 * saved activity view), and every file on it the reader may open. Its parts
 * are in the files next to it: who reads the page (`detail-reader.ts`), its
 * texts (`detail-texts.ts`), its files (`detail-files.ts`), its
 * conversation (`detail-thread.ts`) and the time logged on it
 * (`detail-time.ts`). Its tags are only for the staff (decision 0073); its
 * custom fields (decision 0078) come from `request-fields.ts`, a field the
 * staff fill in only for the staff.
 */
import { and, eq, min } from 'drizzle-orm';

import { request, requestEntry, requestParticipant, user } from '@/db/schema';
import { getGlobalPermissions, type Permission } from '@/lib/authz/permissions';
import {
  type ActivityView,
  type EntryVia,
  formatRequestNumber,
  mayEditDescription,
  parseRequestReference,
  type RatingStars,
  type RequestAudience,
  type RequestPriority,
  type RequestStatus,
} from '@/lib/requests';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { readCompanyBalance, readHoursSettings } from '../hours';
import { orderTerms, textOrder } from '../pagination';
import { loadPictures } from '../people/pictures';
import getRequestPrefix from '../people/request-prefix';
import getStaffName from '../people/staff-name';
import { readSettings } from '../settings';
import {
  getRequestAccess,
  requestAudienceIn,
  type RequestPerson,
  requestPerson,
  type RequestRow,
} from './access';
import { readActivityView } from './activity-view';
import { loadDeadlinesOf, type RequestDeadlines } from './deadline-view';
import requestFiles, { type RequestFileView } from './detail-files';
import { loadRating } from './detail-rating';
import { type PageReader, signedInAsMark, type SignedInAsMark } from './detail-reader';
import {
  editCountOf,
  loadTextRows,
  type PageContext,
  requestText,
  type RequestText,
  shownTexts,
} from './detail-texts';
import { entryView, loadThread, type RequestEntryView } from './detail-thread';
import {
  type CompanyTimeView,
  companyTimeView,
  loadCompanyTimeRows,
  loadTimeRows,
  type RequestTimeView,
  timeView,
} from './detail-time';
import { type LinkedRequestView, linkedRequests, mergedInto, type MergedIntoView } from './links';
import { ASSIGNED, loadSubscribers } from './participants';
import { readRatingsEnabled } from './ratings-setting';
import { requestFieldValues, type RequestFieldValueView } from './request-fields';
import { type TagView, tagsOnRequest } from './tags';
import { requestTypeNames } from './types';

/** A request's rating, as its page shows it (decision 0079). */
export interface RatingView {
  /** The stars, from one to five. */
  stars: RatingStars;
  /** The comment, as plain text; `null` without one. */
  comment: string | null;
  /** When it was rated last. */
  ratedAt: Date;
  /** Who rated it last, by name. */
  by: RequestPerson;
}

/** A request with everything its page shows. */
export interface RequestDetail {
  /** The request's ID. */
  id: string;
  /** Its number. */
  number: number;
  /** The prefix its number is shown with, e.g. "AD". */
  prefix: string;
  /** Its title. */
  title: string;
  /** What was asked. */
  description: RequestText;
  /**
   * Every file on it the reader may open, wherever its text is (on an
   * earlier reply than the page shows, or in a group the reader hides), in
   * the page's order, without removed files; a note's only for readers with
   * `requests:view-internal`. For the Files card and the viewer.
   */
  files: RequestFileView[];
  /** Its type's key. */
  type: string;
  /** Its type's name. */
  typeName: string;
  /** Its status. */
  status: RequestStatus;
  /** When it was last reopened, while it's open again; `null` otherwise. */
  reopenedAt: Date | null;
  /** Its priority, or `null` for readers who don't see priorities. */
  priority: RequestPriority | null;
  /**
   * Its tags, sorted by name (archived ones too: it keeps them), or `null` for readers without
   * `requests:view-internal`: only the staff see tags (decision 0073).
   */
  tags: TagView[] | null;
  /**
   * Its custom fields that are in use, in order, with its values (decision 0078): every one for
   * readers with `requests:view-internal`, the ones the company fills in for everyone else.
   */
  fields: RequestFieldValueView[];
  /**
   * The requests linked to it as related (decision 0077), lowest number first, or `null` for
   * readers without `requests:view-internal`: only the staff see links.
   */
  links: LinkedRequestView[] | null;
  /**
   * The request it was merged into as a duplicate (decision 0077), while it's merged; `null`
   * otherwise. Every reader sees it: the two belong to the same company.
   */
  mergedInto: MergedIntoView | null;
  /** Whether companies rate done requests (`ratings.enabled`, decision 0079). */
  ratingsOn: boolean;
  /**
   * Its rating, for every reader (decision 0079); `null` when it has none or while ratings are
   * off.
   */
  rating: RatingView | null;
  /** Who raised it: for a request raised for someone, that person. */
  raisedBy: RequestPerson;
  /**
   * The staff member who raised it for `raisedBy` (decision 0047), for every
   * reader; left out when `raisedBy` raised it themself.
   */
  raisedOnBehalf?: RequestPerson;
  /**
   * That it was raised while signed in as whoever raised it (`raisedOnBehalf`
   * when it's set, `raisedBy` otherwise), for the readers who may know.
   */
  raisedSignedInAs?: SignedInAsMark;
  /** How it was raised when not on its page: by email; `null` for one raised on the page. */
  via: EntryVia | null;
  /** The staff members it's assigned to, by name; empty while nobody is. */
  assignees: RequestPerson[];
  /**
   * The people subscribed to it that the reader may see, by name, without
   * the ones it's assigned to (they're listed as assignees). The staff see
   * everyone; someone at the company sees the subscribers from their own
   * company, and not which staff members follow along.
   */
  subscribers: RequestPerson[];
  /** Whether the reader is subscribed to it themselves. */
  subscribed: boolean;
  /** When it was raised. */
  createdAt: Date;
  /** When the staff first replied to it, or `null` while they haven't. */
  firstResponseAt: Date | null;
  /**
   * Its SLA deadlines and how each stands now (decision 0061), for every
   * reader; none when its company has no SLA times for its type.
   */
  deadlines: RequestDeadlines;
  /** When it was raised, replied to or changed last (a change of priority doesn't count). */
  lastActivityAt: Date;
  /**
   * Its company. A deactivated company's requests can only be read. `null` for an internal
   * request (decision 0048), which only the staff read: its texts keep their links to the
   * staff's pages, as a note does.
   */
  company: { id: string; name: string; slug: string; deactivated: boolean } | null;
  /** What the reader may do in that company. */
  permissions: Set<Permission>;
  /** How to address the reader: as the staff, as someone who takes part, or as a follower. */
  audience: RequestAudience;
  /** The name the staff are shown with, for the staff's label next to their names. */
  staffName: string;
  /**
   * How the reader reads the activity: its order, and the groups shown
   * (`null` for everything), as their saved choice applies to them (never a
   * group they aren't offered).
   */
  activity: ActivityView;
  /** The entries shown: the latest ones of the groups shown, in the reader's order. */
  entries: RequestEntryView[];
  /**
   * How many earlier entries of the groups shown there are that aren't shown; for a page of
   * the API (`window`), the entries it doesn't hold, so it holds `entries.length` of
   * `entries.length + earlierEntries`.
   */
  earlierEntries: number;
  /**
   * How many earlier chunks of `THREAD_CHUNK` entries are shown besides
   * the latest one: the ones asked for, or as many as reach the entry a link
   * points at when that's further back. "Show earlier" goes on from there.
   */
  earlierChunks: number;
  /**
   * The time logged on it while logging time is turned on (decisions 0066 and 0069): all of it
   * for the staff (`requests:view-internal`), and for someone at the company the time it sees,
   * once there is some; `null` otherwise.
   */
  time: RequestTimeView | CompanyTimeView | null;
}

/** The request an address names ({@link findRequestAddress}). */
export interface RequestAddress {
  /** Its number, e.g. 142. */
  number: number;
  /** How its page's address names it: its number with the current prefix, e.g. "AD-142". */
  reference: string;
}

/**
 * Reads the request an address names: its number after the staff's current
 * prefix, in any case (`/requests/AD-142`, `/r/ad-142`), or its number alone
 * (`/requests/142`, `/r/142`). Only the reference it returns is the address
 * of the request's page (decision 0085): the others redirect there. It
 * checks no access: it only reads the address. A redirect goes there whether
 * or not the request exists or the reader may see it, and the request's page
 * decides that, so a redirect reveals nothing.
 *
 * @param ctx - Service context.
 * @param ref - The part of the address that names the request.
 * @returns The request it names, or `null` when it names none (another prefix, an earlier one
 *   too, or no number).
 */
export async function findRequestAddress(
  ctx: ServiceContext,
  ref: string,
): Promise<RequestAddress | null> {
  const prefix = await getRequestPrefix(ctx.db);
  const number = parseRequestReference(ref.trim(), prefix);
  return number === null ? null : { number, reference: formatRequestNumber(prefix, number) };
}

/**
 * Finds a request the actor may see, for its page's title.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The request's number or ID.
 * @returns Its number and the prefix it's shown with.
 * @throws {ServiceError} `not_found` if it doesn't exist or isn't visible.
 */
export async function findRequest(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<{ number: number; prefix: string }> {
  const [access, prefix] = await Promise.all([
    getRequestAccess(ctx.db, actor, ref),
    getRequestPrefix(ctx.db),
  ]);
  return { number: access.request.number, prefix };
}

/**
 * Loads the people a request's page names besides its history: who raised
 * it, the staff member who raised it for them (if one did), the staff
 * member signed in as whoever raised it when it was raised (if one was),
 * the staff members it's assigned to and its subscribers who can read it by
 * now (`loadSubscribers`), both by name.
 *
 * @param ctx - Service context.
 * @param found - The request.
 * @returns Their rows; `null` for an account that's gone, or a staff member there wasn't.
 */
async function loadPeople(ctx: ServiceContext, found: RequestRow) {
  const [raisedBy, raisedOnBehalfBy, raisedByStaff, assignees, following] = await Promise.all([
    found.createdBy
      ? ctx.db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(eq(user.id, found.createdBy))
      : [],
    found.createdOnBehalfBy
      ? ctx.db
          .select({ id: user.id, name: user.name })
          .from(user)
          .where(eq(user.id, found.createdOnBehalfBy))
      : [],
    found.createdSignedInAsStaffId
      ? ctx.db
          .select({ name: user.name })
          .from(user)
          .where(eq(user.id, found.createdSignedInAsStaffId))
      : [],
    ctx.db
      .select({ id: user.id, name: user.name })
      .from(requestParticipant)
      .innerJoin(user, eq(requestParticipant.userId, user.id))
      .where(and(eq(requestParticipant.requestId, found.id), ASSIGNED))
      .orderBy(...orderTerms('asc', textOrder(user.name), user.id)),
    loadSubscribers(ctx.db, found),
  ]);
  return {
    raisedBy: raisedBy[0] ?? null,
    raisedOnBehalfBy: raisedOnBehalfBy[0] ?? null,
    raisedByStaff: raisedByStaff[0] ?? null,
    assignees,
    following,
  };
}

/**
 * When the staff first replied to a request.
 *
 * @param ctx - Service context.
 * @param requestId - The request.
 * @returns When, or `null` while they haven't.
 */
async function firstStaffReplyAt(ctx: ServiceContext, requestId: string): Promise<Date | null> {
  const [first] = await ctx.db
    .select({ at: min(requestEntry.createdAt) })
    .from(requestEntry)
    .where(
      and(
        eq(requestEntry.requestId, requestId),
        eq(requestEntry.kind, 'comment'),
        eq(requestEntry.authorSide, 'staff'),
      ),
    );
  return first?.at ?? null;
}

/**
 * Loads a request with its conversation: the latest `THREAD_CHUNK`
 * entries, and as many earlier chunks as asked for, of the groups the reader
 * shows and in their order (their saved activity view, `readActivityView`).
 *
 * Readers who don't see priorities get none: not the request's, and not the
 * history's entries about it. Nor does a saved choice ever show them an
 * internal note: the groups apply on top of what they may see. An entry a
 * link points at (`options.entry`, from an email) is shown whatever groups
 * the reader chose, as long as they may see it, and with everything down to
 * it: the conversation shows as many earlier chunks as reach it, without a
 * gap, and says how many it shows (`earlierChunks`). An entry further back
 * than `MAX_EARLIER_CHUNKS` reach leaves the chunks as asked.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The request's number or ID.
 * @param options - Options.
 * @param options.earlier - How many earlier chunks to add (at most `MAX_EARLIER_CHUNKS`).
 * @param options.entry - The ID of the entry a link points at, shown whatever groups the reader
 *   chose and with as many earlier chunks as reach it; anything that isn't an ID is left out.
 * @param options.window - For the API (decision 0081): a page of every entry the reader may
 *   see, oldest first, whatever their saved view (`earlier` and `entry` are then ignored).
 * @param options.window.offset - How many entries to skip.
 * @param options.window.limit - How many to load.
 * @param options.timeEntry - For the API: the logged time holds this entry only (if the reader
 *   may see it), however many there are; its totals stay the request's.
 * @returns The request.
 * @throws {ServiceError} `not_found` if it doesn't exist or isn't visible.
 */
export async function getRequest(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  options: {
    earlier?: number;
    entry?: string | null;
    window?: { offset: number; limit: number };
    timeEntry?: string;
  } = {},
): Promise<RequestDetail> {
  const [{ request: found, company, permissions }, saved, hours] = await Promise.all([
    getRequestAccess(ctx.db, actor, ref),
    // A page of the API shows every group, in the order entries happened.
    options.window
      ? { order: 'oldest' as const, groups: null }
      : readActivityView(ctx.db, actor.id),
    readHoursSettings(ctx.db),
  ]);
  const reader: PageReader = {
    actor,
    permissions,
    globalPermissions: getGlobalPermissions(actor),
    internal: permissions.has('requests:view-internal'),
  };
  // The time logged on it is for the staff, while logging time is turned on, and what its
  // company has left of its reserved hours for those of them who may know (decision 0068).
  // Someone at the company gets the time it sees (decision 0069).
  const showsTime = reader.internal && hours.enabled;
  const showsBalance = showsTime && company !== null && permissions.has('hours:view');
  const showsCompanyTime = !reader.internal && hours.enabled && company !== null;
  const [
    people,
    textRows,
    thread,
    staffName,
    prefix,
    firstResponseAt,
    typeNames,
    deadlines,
    timeRows,
    zone,
    balance,
    companyTimeRows,
    tags,
    fields,
    links,
    original,
    ratingsOn,
    descriptionRows,
  ] = await Promise.all([
    loadPeople(ctx, found),
    loadTextRows(ctx, found.id, reader.internal),
    loadThread(ctx, found.id, reader, saved, { ...options, withoutTime: !hours.enabled }),
    getStaffName(ctx.db),
    getRequestPrefix(ctx.db),
    firstStaffReplyAt(ctx, found.id),
    requestTypeNames(ctx.db),
    loadDeadlinesOf(ctx.db, found.id),
    showsTime ? loadTimeRows(ctx.db, found.id, found.type, options.timeEntry) : null,
    showsTime ? readSettings(ctx.db, ['staff.default_time_zone']) : null,
    showsBalance ? readCompanyBalance(ctx.db, company.id) : null,
    showsCompanyTime ? loadCompanyTimeRows(ctx.db, found.id, company.id, options.timeEntry) : null,
    reader.internal ? tagsOnRequest(ctx.db, found.id) : null,
    requestFieldValues(
      ctx.db,
      found.id,
      { ...reader, readOnly: company?.deactivatedAt != null },
      found.status,
    ),
    reader.internal ? linkedRequests(ctx.db, found.id) : null,
    mergedInto(ctx.db, found.mergedIntoId),
    readRatingsEnabled(ctx.db),
    // The description again, with how many times it was edited in the same statement, so its
    // editor never pairs it with a count from after a later edit.
    ctx.db
      .select({
        text: request.description,
        format: request.descriptionFormat,
        editedAt: request.descriptionEditedAt,
        edits: editCountOf(request.id, null),
      })
      .from(request)
      .where(eq(request.id, found.id)),
  ]);
  const [description] = descriptionRows;
  // Gone since its access was checked (its company deleted): as if it never was.
  if (!description) {
    throw notFoundError();
  }
  const ratingRow = ratingsOn ? await loadRating(ctx.db, found.id) : null;

  // The subscribers the reader may see: the company's own for someone at the company, and
  // never someone the request is assigned to, who is listed as that.
  const assigned = new Set(people.assignees.map(({ id }) => id));
  const subscribers = people.following.filter(
    ({ id, member }) => !assigned.has(id) && (reader.internal || member),
  );
  // Everyone the page names, with their pictures, in one go.
  const pictures = await loadPictures(ctx.db, [
    found.createdBy,
    ratingRow?.ratedBy.id ?? null,
    found.createdOnBehalfBy,
    ...people.assignees.map(({ id }) => id),
    ...subscribers.map(({ id }) => id),
    ...thread.latest.flatMap(({ author, subject, timeWorker }) => [
      author?.id ?? null,
      subject?.id ?? null,
      timeWorker?.id ?? null,
    ]),
    ...(timeRows?.entries.map(({ worker }) => worker?.id ?? null) ?? []),
    ...(companyTimeRows?.entries.map(({ worker }) => worker?.id ?? null) ?? []),
  ]);
  const page: PageContext = {
    reader,
    found,
    company,
    staffName,
    texts: shownTexts(reader, company, textRows),
    pictures,
    typeNames,
  };
  /**
   * The time on the request as its reader sees it: the staff's view, the
   * company's once it sees some time, or none.
   *
   * @returns The view, or `null`.
   */
  const requestTimeOf = (): RequestTimeView | CompanyTimeView | null => {
    if (timeRows && zone) {
      return timeView(timeRows, {
        reader,
        place: company ? 'company' : 'internal',
        deactivated: company?.deactivatedAt != null,
        hours,
        timeZone: zone['staff.default_time_zone'],
        pictures,
        balance,
      });
    }
    if (companyTimeRows && companyTimeRows.totals.count > 0) {
      return companyTimeView(companyTimeRows, { reader, pictures });
    }
    return null;
  };
  // Loaded newest first, turned around for a reader who reads the oldest first; a page of the
  // API is loaded oldest first.
  const entries = (
    thread.activity.order === 'oldest' && !options.window ? thread.latest.reverse() : thread.latest
  ).map((row) => entryView(page, row));
  // A staff member signed in as someone did the work of whoever raised it: for a request raised
  // for someone, the staff member who raised it for them.
  const raisedSignedInAs = signedInAsMark(
    reader,
    { signedInAs: found.createdSignedInAs, staff: people.raisedByStaff },
    found.createdOnBehalf ? found.createdOnBehalfBy : found.createdBy,
  );
  return {
    id: found.id,
    number: found.number,
    prefix,
    title: found.title,
    description: requestText(page, {
      entryId: null,
      ...description,
      mayEdit: mayEditDescription(permissions, found.status),
      staffOnly: false,
    }),
    files: requestFiles(reader, textRows.attached, thread.activity.order),
    type: found.type,
    typeName: typeNames.get(found.type) ?? found.type,
    status: found.status,
    reopenedAt: found.reopenedAt,
    priority: reader.internal ? found.priority : null,
    tags,
    fields,
    links,
    mergedInto: original,
    ratingsOn,
    rating: ratingRow && {
      stars: ratingRow.stars,
      comment: ratingRow.comment,
      ratedAt: ratingRow.ratedAt,
      by: requestPerson(ratingRow.ratedBy, 'company', actor, pictures),
    },
    raisedBy: requestPerson(
      people.raisedBy ?? { id: null, name: null },
      found.createdBySide,
      actor,
      pictures,
    ),
    ...(found.createdOnBehalf && {
      raisedOnBehalf: requestPerson(
        people.raisedOnBehalfBy ?? { id: null, name: null },
        'staff',
        actor,
        pictures,
      ),
    }),
    ...(raisedSignedInAs && { raisedSignedInAs }),
    via: found.via,
    assignees: people.assignees.map((person) => requestPerson(person, 'staff', actor, pictures)),
    // Someone on the staff who is also in the company is a colleague to the company's readers.
    subscribers: subscribers.map(({ id, name, staff }) =>
      requestPerson({ id, name }, reader.internal && staff ? 'staff' : 'company', actor, pictures),
    ),
    subscribed: people.following.some(({ id }) => id === actor.id),
    createdAt: found.createdAt,
    firstResponseAt,
    deadlines,
    lastActivityAt: found.lastActivityAt,
    company: company && {
      id: company.id,
      name: company.name,
      slug: company.slug,
      deactivated: company.deactivatedAt !== null,
    },
    permissions,
    audience: requestAudienceIn(actor, company),
    staffName,
    activity: thread.activity,
    entries,
    earlierEntries: thread.total - entries.length,
    earlierChunks: thread.earlierChunks,
    time: requestTimeOf(),
  };
}
