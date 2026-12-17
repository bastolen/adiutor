/**
 * @file Lists of requests: the companies someone sees requests of, and the
 * requests themselves, across companies or in one, one page at a time, with
 * who each is assigned to. The staff's lists hold the internal requests too,
 * which have no company (decision 0048), so every query left-joins a
 * request's company.
 */
import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  like,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';

import {
  company,
  request,
  requestDeadline,
  requestEntry,
  requestParticipant,
  requestTag,
  requestType,
  tag,
  user,
} from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_TAG_FILTER } from '@/lib/input-rules';
import {
  ACTIVE_REQUEST_STATUSES,
  DEFAULT_REQUEST_STATUS_FILTER,
  INTERNAL_CHOICE,
  isRequestPriority,
  isRequestStatus,
  isRequestStatusFilter,
  isClosedStatus,
  isRequestTypeKey,
  isTagKey,
  isWrittenEntryKind,
  REQUEST_PRIORITIES,
  type RequestAudience,
  requestNumberStartInSearch,
  type RequestPriority,
  type RequestStatus,
  type RequestStatusFilter,
  statusesOfFilter,
  type WrittenEntryKind,
} from '@/lib/requests';
import {
  excerptAround,
  type ExcerptPart,
  LIST_EXCERPT_LENGTH,
  plainTextOf,
  searchWords,
} from '@/lib/search';
import {
  type DeadlineLabel,
  deadlineLabels,
  isDeadlineFilter,
  isReportMonth,
  isReportOutcome,
  outcomeParts,
} from '@/lib/slas';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { REQUESTS_TABLE, STAFF_REQUESTS_TABLE, type StaffRequestSort } from '@/lib/tables/tables';
import { idSchema } from '@/lib/validation';

import { getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { orderTerms, paginate, textOrder } from '../pagination';
import { loadPictures } from '../people/pictures';
import getRequestPrefix from '../people/request-prefix';
import getStaffName from '../people/staff-name';
import containsPattern, { searchQuery } from '../search';
import { outcomeCondition, reportTimeZone } from '../slas';
import {
  permissionsIn,
  requestAudienceIn,
  type RequestPerson,
  requestPerson,
  requestScope,
  visibleRequests,
} from './access';
import { loadRequestDeadlines } from './deadline-view';
import { ASSIGNED } from './participants';
import { descriptionMatches, entriesMatch, entryMatches, titleMatches } from './search';
import { type TagLabel, tagsOnRequests } from './tags';

/** A company whose requests someone sees. */
export interface RequestCompany {
  /** The company's ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Its URL name. */
  slug: string;
  /** Whether they may raise a request in it. */
  canRaise: boolean;
}

/**
 * Lists the companies whose requests the actor sees, by name: every company
 * for the staff, their active companies for everyone else. It's what a
 * request list filters by, and what a new request is raised in.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns The companies; empty for someone in no company.
 */
export async function listRequestCompanies(
  ctx: ServiceContext,
  actor: Actor,
): Promise<RequestCompany[]> {
  const scope = requestScope(actor);
  if (!scope.everyCompany && scope.memberOf.length === 0) {
    return [];
  }
  const rows = await ctx.db
    .select({
      id: company.id,
      name: company.name,
      slug: company.slug,
      deactivatedAt: company.deactivatedAt,
    })
    .from(company)
    .where(
      scope.everyCompany
        ? undefined
        : and(inArray(company.id, scope.memberOf), isNull(company.deactivatedAt)),
    )
    .orderBy(...orderTerms('asc', textOrder(company.name), company.id));
  return rows.map(({ deactivatedAt, ...row }) => ({
    ...row,
    // The staff keep their rights in a deactivated company, but its requests are read-only.
    canRaise:
      deactivatedAt === null &&
      permissionsIn(actor, { id: row.id, deactivatedAt }).has('requests:contribute'),
  }));
}

/** What {@link listRequests} can be asked for: filters, a search, and the table's sort and page. */
export interface ListRequestsOptions extends Partial<TableState<StaffRequestSort>> {
  /**
   * Text to look for: in the title, a request's number ("AD-142", "142"), or
   * the words of what's written on it that the reader may read (`matchesSearch`).
   */
  search?: string;
  /** A status filter (`REQUEST_STATUS_FILTERS`); anything else shows the requests that are still worked on. */
  status?: string;
  /** One status only (`REQUEST_STATUSES`), instead of `status`'s group; anything else is ignored. */
  only?: string;
  /**
   * One company's requests only: its ID or URL name; or the internal requests only
   * (`INTERNAL_CHOICE`), for the staff.
   */
  company?: string;
  /** One type only, by its key; a key no type has, or anything else, shows every type. */
  type?: string;
  /** One priority only (`REQUEST_PRIORITIES`), for those who see priorities; ignored otherwise. */
  priority?: string;
  /**
   * The requests someone is assigned to, for the staff: `me`, a staff
   * member's user ID, or `none` for those nobody is assigned to. Ignored for
   * everyone else, and when it's none of these.
   */
  assignee?: string;
  /**
   * The requests with an overdue SLA deadline (`overdue`), for the staff;
   * ignored for everyone else, and when it's anything else.
   */
  deadline?: string;
  /** A report's outcome (`REPORT_OUTCOMES`), for everyone: what one of its numbers counts. */
  outcome?: string;
  /** The month (`YYYY-MM`) of `outcome`; without one, the report's 12 months. */
  month?: string;
  /**
   * The keys of tags a request must all have, for the staff (decision 0073);
   * ignored for everyone else. See {@link RequestListFilters.tags}.
   */
  tags?: readonly string[];
}

/** A request in a list. */
export interface RequestListItem {
  /** The request's ID. */
  id: string;
  /** Its number. */
  number: number;
  /** Its title. */
  title: string;
  /** Its status. */
  status: RequestStatus;
  /** Whether it was done or cancelled before and is open again. */
  reopened: boolean;
  /** Its type's key. */
  type: string;
  /** Its type's name. */
  typeName: string;
  /** Its priority, or `null` for readers who don't see priorities. */
  priority: RequestPriority | null;
  /** Its company; `null` for an internal request, which only the staff read. */
  company: { id: string; name: string; slug: string } | null;
  /** The staff members it's assigned to, by name; empty while nobody is. */
  assignees: RequestPerson[];
  /** When it was raised, replied to or changed last. */
  lastActivityAt: Date;
  /**
   * Its SLA deadlines that are due soon, overdue, missed or paused, for every
   * reader (decision 0061): the labels under its title.
   */
  deadlineLabels: DeadlineLabel[];
  /**
   * Its tags, sorted by name, for readers with `requests:view-internal` (the
   * staff, decision 0073); always empty for everyone else.
   */
  tags: TagLabel[];
  /**
   * How to address the reader about it: as the staff, as someone who takes
   * part in its company, or as a follower there. The same as on the
   * request's own page (`RequestDetail.audience`).
   */
  audience: RequestAudience;
  /**
   * Where a search found it, when that's outside its title and number: its
   * description, or one of the replies (and, for the staff, internal notes)
   * the reader may read, with an excerpt. `null` without a search, and when
   * the title or number matched.
   */
  found: SearchFound | null;
}

/** Where a search found a request, outside its title and number. */
export interface SearchFound {
  /** The text it was found in: the description, a reply (`comment`) or an internal note. */
  place: 'description' | WrittenEntryKind;
  /** Who wrote the reply or note, by name only; `null` for the description. */
  author: RequestPerson | null;
  /** The text around the first word found, with the words found marked; built as text. */
  excerpt: ExcerptPart[];
}

/** A request's priority as a number, lowest first, to sort by. */
const PRIORITY_RANK = sql`case ${request.priority} ${sql.join(
  REQUEST_PRIORITIES.map((priority, rank) => sql`when ${priority} then ${rank}`),
  sql` `,
)} end`;

/** When a request's next SLA deadline is due: the soonest of those that run; `null` without one. */
const NEXT_DUE = sql`(select min(${requestDeadline.dueAt}) from ${requestDeadline} where ${requestDeadline.requestId} = ${request.id} and ${requestDeadline.state} = 'running')`;

/** Whether a request has an SLA deadline that's overdue: running, and past due. */
const OVERDUE = sql`exists (select 1 from ${requestDeadline} where ${requestDeadline.requestId} = ${request.id} and ${requestDeadline.state} = 'running' and ${requestDeadline.dueAt} <= now())`;

/**
 * The ORDER BY terms of a request list, and of a lane of the board, which
 * keeps the list's sort.
 *
 * @param state - The table's state.
 * @returns The terms, ending with the request's ID.
 */
export function requestListOrder(state: TableState<StaffRequestSort>): SQL[] {
  switch (state.sort) {
    case 'raised':
      return orderTerms(state.dir, request.createdAt, request.id);
    case 'priority':
      return orderTerms(state.dir, PRIORITY_RANK, request.id);
    case 'due':
      // A request without a running deadline comes last, whichever way.
      return [
        state.dir === 'asc' ? sql`${NEXT_DUE} asc nulls last` : sql`${NEXT_DUE} desc nulls last`,
        ...orderTerms(state.dir, request.id),
      ];
    default:
      return orderTerms(state.dir, request.lastActivityAt, request.id);
  }
}

/**
 * Completes and checks the sort, direction, page and size a list of
 * requests (or the board) was asked for: the staff's table, which also
 * sorts by priority and by the next deadline, or everyone else's, for whom
 * either sort is the default sort instead.
 *
 * @param actor - The reader.
 * @param table - What was asked for (any part may be missing).
 * @returns The state.
 */
export function requestTableState(
  actor: Actor,
  table: Partial<TableState<StaffRequestSort>>,
): TableState<StaffRequestSort> {
  return requestScope(actor).internal
    ? resolveTableState(STAFF_REQUESTS_TABLE, table)
    : resolveTableState(REQUESTS_TABLE, {
        ...table,
        sort: table.sort === 'priority' || table.sort === 'due' ? undefined : table.sort,
      });
}

/**
 * The words a search looks for in what's written (`searchWords`): none when
 * the term is a request's number with a prefix or "#" ("AD-142"), which
 * names a request rather than words in one. Bare digits are looked for in
 * the texts too: they may be an order number someone wrote.
 *
 * @param term - The search term, trimmed.
 * @returns The words.
 */
function textSearchWords(term: string): string[] {
  return requestNumberStartInSearch(term) !== null && !/^\d+$/.test(term) ? [] : searchWords(term);
}

/**
 * The condition of a search: the term is a number that the request's number
 * starts with ("AD-1" finds 1, 10 to 19, 100 and up), so a number narrows the
 * list as it's typed; or the title contains the term; or every word of it
 * (`textSearchWords`) starts a word of one text the reader may read: the title,
 * the description, a reply, or an internal note for readers with
 * `requests:view-internal` (see `./search.ts`).
 *
 * @param term - The search term, trimmed and not empty.
 * @param internal - Whether the reader sees what only the staff see.
 * @returns The condition.
 */
function matchesSearch(term: string, internal: boolean): SQL | undefined {
  const inTitle = ilike(request.title, containsPattern(term));
  const digits = requestNumberStartInSearch(term);
  const inTexts: (SQL | undefined)[] = [inTitle];
  if (textSearchWords(term).length > 0) {
    const query = searchQuery(term);
    inTexts.push(titleMatches(query), descriptionMatches(query), entriesMatch(query, internal));
  }
  if (digits === null) {
    return or(...inTexts);
  }
  // Only digits, so nothing in it means anything to LIKE. The title search reads every row
  // the filters leave anyway, so comparing the number as text costs nothing more.
  return or(like(sql`${request.number}::text`, `${digits}%`), ...inTexts);
}

/**
 * Loads who a page of requests is assigned to, with their pictures.
 *
 * @param ctx - Service context.
 * @param actor - The reader, for what they may learn about each person (`requestPerson`).
 * @param requestIds - The requests on the page.
 * @returns Each request's assignees by name; requests nobody is assigned to are left out.
 */
async function assigneesOf(
  ctx: ServiceContext,
  actor: Actor,
  requestIds: string[],
): Promise<Map<string, RequestPerson[]>> {
  const assigned = new Map<string, RequestPerson[]>();
  if (requestIds.length === 0) {
    return assigned;
  }
  const rows = await ctx.db
    .select({ requestId: requestParticipant.requestId, id: user.id, name: user.name })
    .from(requestParticipant)
    .innerJoin(user, eq(requestParticipant.userId, user.id))
    .where(and(inArray(requestParticipant.requestId, requestIds), ASSIGNED))
    .orderBy(...orderTerms('asc', textOrder(user.name), user.id));
  const pictures = await loadPictures(
    ctx.db,
    rows.map(({ id }) => id),
  );
  rows.forEach(({ requestId, ...person }) => {
    const people = assigned.get(requestId) ?? [];
    people.push(requestPerson(person, 'staff', actor, pictures));
    assigned.set(requestId, people);
  });
  return assigned;
}

/**
 * The condition of the staff's assignee filter: the requests the actor or a
 * staff member is assigned to, or those nobody is.
 *
 * @param assignee - `me`, a user ID or `none`.
 * @param actor - The acting user, for `me`.
 * @returns The condition, or `undefined` when the value is none of these.
 */
function assignedTo(assignee: string, actor: Actor): SQL | undefined {
  /**
   * Whether anyone is assigned to the request, or one person.
   *
   * @param userId - The person; anyone when left out.
   * @returns The condition.
   */
  const anyone = (userId?: string) =>
    sql`exists (select 1 from ${requestParticipant} where ${requestParticipant.requestId} = ${request.id} and ${requestParticipant.role} = 'assignee'${
      userId === undefined ? sql`` : sql` and ${requestParticipant.userId} = ${userId}`
    })`;
  if (assignee === 'none') {
    return not(anyone());
  }
  if (assignee === 'me') {
    return anyone(actor.id);
  }
  const userId = idSchema.safeParse(assignee);
  return userId.success ? anyone(userId.data) : undefined;
}

/** What narrows a list of requests down: see {@link requestListCondition}. */
export interface RequestListFilters {
  /** Text to look for in the title, the number, or what's written on a request (`matchesSearch`). */
  search?: string;
  /**
   * The statuses to include, or `null` for every status. A set of statuses
   * that are all still worked on leaves out a deactivated company's
   * requests across companies.
   */
  statuses: readonly RequestStatus[] | null;
  /**
   * One company's requests only: its ID or URL name; or the internal requests only
   * (`INTERNAL_CHOICE`).
   */
  company?: string;
  /** One type only, by its key; a key no type has, or anything else, shows every type. */
  type?: string;
  /** One priority only, for readers who see priorities; ignored otherwise. */
  priority?: string;
  /** `me`, a staff member's user ID or `none`, for the staff; ignored otherwise. */
  assignee?: string;
  /** `overdue` (`DEADLINE_FILTERS`), for the staff; ignored otherwise. */
  deadline?: string;
  /**
   * A report's outcome (`REPORT_OUTCOMES`, e.g. `response-missed`), for
   * everyone: the requests a number in an SLA report counts. With it, `type`
   * is the deadline's type, as the report counted it.
   */
  outcome?: string;
  /** The month (`YYYY-MM`) of `outcome`; without one, the report's 12 months. */
  month?: string;
  /**
   * The keys of tags a request must all have, for the staff; ignored
   * otherwise. A key no tag has narrows nothing, as a type's does; at most
   * `MAX_TAG_FILTER` count, the rest (and anything that isn't a key) are
   * ignored.
   */
  tags?: readonly string[];
}

/**
 * Whether a request has a tag, or no tag has the key: what a list filtered
 * by that tag keeps.
 *
 * @param key - The tag's key.
 * @returns The condition.
 */
function taggedWith(key: string): SQL {
  return sql`(exists (select 1 from ${requestTag} inner join ${tag} on ${tag.id} = ${requestTag.tagId} where ${requestTag.requestId} = ${request.id} and ${tag.key} = ${key}) or not exists (select 1 from ${tag} where ${tag.key} = ${key}))`;
}

/**
 * The WHERE of a list of requests, for a query on `request` left-joined with
 * `company` (an internal request has none): what the actor may see, narrowed
 * by the filters. It's what
 * {@link listRequests} and any other view of the requests (a board) share.
 * (`visibleRequests` in `access.ts` is only the part that is about access.)
 *
 * Across companies, the requests of a deactivated company are left out when
 * every status asked for is still worked on (they're in the other lists and
 * in the company's own); an internal request has no company to be
 * deactivated, so it stays. Priority, assignee, deadline and tags (a request
 * must have every tag chosen) only narrow the list for readers with
 * `requests:view-internal`; a report's outcome narrows
 * it for everyone, to the requests they see.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param filters - What narrows the list down.
 * @returns The condition; `undefined` when nothing narrows the list.
 * @throws {ServiceError} `not_found` when asked for a company the actor may not see, or for
 *   the internal requests by someone who isn't on the staff.
 */
export async function requestListCondition(
  ctx: ServiceContext,
  actor: Actor,
  filters: RequestListFilters,
): Promise<SQL | undefined> {
  const scope = requestScope(actor);
  const {
    search = '',
    statuses,
    company: companyRef,
    type,
    priority,
    assignee,
    deadline,
    outcome,
    month,
    tags = [],
  } = filters;
  const conditions: (SQL | undefined)[] = [visibleRequests(scope)];
  if (companyRef === INTERNAL_CHOICE) {
    // Only the staff read internal requests: for anyone else they're like a company they can't see.
    if (!scope.everyCompany) {
      throw notFoundError();
    }
    conditions.push(isNull(request.companyId));
  } else if (companyRef) {
    const access = await getCompanyAccess(ctx.db, actor, companyRef);
    if (!access.permissions.has('requests:view')) {
      throw notFoundError();
    }
    conditions.push(eq(request.companyId, access.company.id));
  } else if (statuses && statuses.every((status) => !isClosedStatus(status))) {
    // Left-joined, an internal request has no company, so none that's deactivated: it stays.
    conditions.push(isNull(company.deactivatedAt));
  }
  if (statuses) {
    conditions.push(inArray(request.status, [...statuses]));
  }
  const reportOutcome = isReportOutcome(outcome) ? outcome : null;
  // With a report's outcome, the type is the deadline's (as the report counted it, which a later
  // change of the request's type doesn't move), so it narrows the outcome below instead.
  if (isRequestTypeKey(type) && !reportOutcome) {
    // A key no type has shows every type, as anything else does.
    conditions.push(
      or(
        eq(request.type, type),
        sql`not exists (select 1 from ${requestType} where ${requestType.key} = ${type})`,
      ),
    );
  }
  if (scope.internal && isRequestPriority(priority)) {
    conditions.push(eq(request.priority, priority));
  }
  if (scope.internal && assignee) {
    conditions.push(assignedTo(assignee, actor));
  }
  if (scope.internal && isDeadlineFilter(deadline)) {
    conditions.push(OVERDUE);
  }
  if (scope.internal) {
    // Every tag chosen, each a condition of its own: a request needs all of them.
    [...new Set(tags.filter(isTagKey))]
      .slice(0, MAX_TAG_FILTER)
      .forEach((key) => conditions.push(taggedWith(key)));
  }
  if (reportOutcome) {
    // What a number in an SLA report counts, which everyone who reads the report may list.
    const { kind, result } = outcomeParts(reportOutcome);
    const zone = await reportTimeZone(ctx);
    const ofType = isRequestTypeKey(type) ? sql` and ${requestDeadline.typeKey} = ${type}` : sql``;
    conditions.push(
      sql`exists (select 1 from ${requestDeadline} where ${requestDeadline.requestId} = ${request.id} and ${requestDeadline.kind} = ${kind}${ofType} and ${outcomeCondition(result, zone, isReportMonth(month) ? month : null)})`,
    );
  }
  const term = search.trim();
  if (term) {
    conditions.push(matchesSearch(term, scope.internal));
  }
  return and(...conditions);
}

/**
 * The columns {@link loadRequestListItems} needs of each request, from `request` left-joined
 * with its company (none for an internal request) and joined with its type.
 */
export const requestListColumns = {
  id: request.id,
  number: request.number,
  title: request.title,
  status: request.status,
  reopenedAt: request.reopenedAt,
  type: request.type,
  typeName: requestType.name,
  priority: request.priority,
  lastActivityAt: request.lastActivityAt,
  company: { id: company.id, name: company.name, slug: company.slug },
  companyDeactivatedAt: company.deactivatedAt,
};

/** A request as {@link requestListColumns} selects it. */
export type RequestListRow = Omit<
  RequestListItem,
  'assignees' | 'reopened' | 'audience' | 'deadlineLabels' | 'tags' | 'found'
> & {
  /** When it was reopened, or `null`. */
  reopenedAt: Date | null;
  /** When its company was deactivated, or `null` (also for an internal request). */
  companyDeactivatedAt: Date | null;
};

/**
 * Whether a search matched a request by its number, or its title contained
 * it, as `matchesSearch` does. Whether the title has its words is asked of
 * the database (`titleMatches`), which reads words as the index does.
 *
 * @param row - The request.
 * @param row.number - Its number.
 * @param row.title - Its title.
 * @param term - The search, trimmed.
 * @returns Whether the number matched or the title contains the search.
 */
function foundByNumberOrTitle({ number, title }: { number: number; title: string }, term: string) {
  const digits = requestNumberStartInSearch(term);
  return (
    (digits !== null && String(number).startsWith(digits)) ||
    title.toLowerCase().includes(term.toLowerCase())
  );
}

/**
 * Finds where a search found each request of a page that its number and
 * title don't explain: the description, else the latest reply (or, for
 * readers with `requests:view-internal`, internal note) that has every word,
 * the same texts `matchesSearch` looked in. Three queries, whatever the page.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param rows - The page's requests.
 * @param search - The search, as typed.
 * @param excerptLength - The most characters an excerpt shows.
 * @returns Where each was found, by request ID; requests without one are left out.
 */
async function whereFound(
  ctx: ServiceContext,
  actor: Actor,
  rows: readonly RequestListRow[],
  search: string,
  excerptLength: number,
): Promise<Map<string, SearchFound>> {
  const found = new Map<string, SearchFound>();
  const term = search.trim();
  const words = textSearchWords(term);
  const candidates = rows.filter((row) => !foundByNumberOrTitle(row, term)).map(({ id }) => id);
  if (candidates.length === 0 || words.length === 0) {
    return found;
  }
  const { internal } = requestScope(actor);
  const query = searchQuery(term);
  const inTitle = new Set(
    (
      await ctx.db
        .select({ id: request.id })
        .from(request)
        .where(and(inArray(request.id, candidates), titleMatches(query)))
    ).map(({ id }) => id),
  );
  const ids = candidates.filter((id) => !inTitle.has(id));
  if (ids.length === 0) {
    return found;
  }
  const [descriptions, entries] = await Promise.all([
    ctx.db
      .select({ id: request.id, description: request.description })
      .from(request)
      .where(and(inArray(request.id, ids), descriptionMatches(query))),
    ctx.db
      .selectDistinctOn([requestEntry.requestId], {
        requestId: requestEntry.requestId,
        kind: requestEntry.kind,
        body: requestEntry.body,
        authorSide: requestEntry.authorSide,
        author: { id: user.id, name: user.name },
      })
      .from(requestEntry)
      .leftJoin(user, eq(requestEntry.authorId, user.id))
      .where(and(inArray(requestEntry.requestId, ids), entryMatches(query, internal)))
      .orderBy(requestEntry.requestId, desc(requestEntry.id)),
  ]);
  /**
   * The excerpt of a stored text around the first word found.
   *
   * @param text - The stored Markdown.
   * @returns The excerpt's parts.
   */
  const excerptOf = (text: string) => excerptAround(plainTextOf(text), words, excerptLength);
  const pictures = await loadPictures(
    ctx.db,
    entries.flatMap(({ author }) => (author ? [author.id] : [])),
  );
  entries.forEach(({ requestId, kind, body, authorSide, author }) => {
    if (body !== null && isWrittenEntryKind(kind)) {
      found.set(requestId, {
        place: kind,
        author: requestPerson(author ?? { id: null, name: null }, authorSide, actor, pictures),
        excerpt: excerptOf(body),
      });
    }
  });
  // The description comes first: it's what the request is about.
  descriptions.forEach(({ id, description }) => {
    found.set(id, { place: 'description', author: null, excerpt: excerptOf(description) });
  });
  return found;
}

/** What {@link loadRequestListItems} is told of the search that picked the rows. */
export interface ListSearch {
  /** The search, as typed; empty or left out for none. */
  search?: string;
  /** The most characters an excerpt of where it was found shows (`LIST_EXCERPT_LENGTH`). */
  excerptLength?: number;
}

/**
 * Turns selected request rows into what a list shows: who each is assigned
 * to (with pictures), how to address the reader per company, the labels of
 * its deadlines, no priority or tags for readers who don't see them
 * (only the staff see tags, so nothing about them is read for anyone else),
 * and, with a search, where it found each request outside its title.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param rows - Requests selected with {@link requestListColumns}.
 * @param listSearch - The search that picked them, if any.
 * @param listSearch.search - The search, as typed; none for no search.
 * @param listSearch.excerptLength - The most characters an excerpt shows.
 * @returns The items, in the order of the rows.
 */
export async function loadRequestListItems(
  ctx: ServiceContext,
  actor: Actor,
  rows: RequestListRow[],
  { search = '', excerptLength = LIST_EXCERPT_LENGTH }: ListSearch = {},
): Promise<RequestListItem[]> {
  const { internal } = requestScope(actor);
  const ids = rows.map(({ id }) => id);
  const [assigned, deadlines, tagged, found] = await Promise.all([
    assigneesOf(ctx, actor, ids),
    loadRequestDeadlines(ctx.db, ids),
    internal ? tagsOnRequests(ctx.db, ids) : new Map<string, TagLabel[]>(),
    search.trim()
      ? whereFound(ctx, actor, rows, search, excerptLength)
      : new Map<string, SearchFound>(),
  ]);
  return rows.map(({ reopenedAt, companyDeactivatedAt, ...row }) => ({
    ...row,
    assignees: assigned.get(row.id) ?? [],
    deadlineLabels: deadlineLabels(deadlines.get(row.id)?.deadlines ?? []),
    reopened: reopenedAt !== null,
    priority: internal ? row.priority : null,
    tags: tagged.get(row.id) ?? [],
    // Per company: someone can take part in one and only follow another.
    audience: requestAudienceIn(
      actor,
      row.company && { id: row.company.id, deactivatedAt: companyDeactivatedAt },
    ),
    found: found.get(row.id) ?? null,
  }));
}

/**
 * Lists the requests the actor sees, one page at a time: every company's and
 * the internal ones for the staff, their active companies' for everyone
 * else, or one company's (or only the internal ones).
 * By default the requests that are still worked on, the one with the latest
 * activity first.
 *
 * Across companies, the requests of a deactivated company are left out of
 * the lists of what's still worked on (`active`, `waiting`): nobody can work
 * on them. They're in the other lists and in the company's own.
 *
 * Readers who don't see priorities get none, and can't filter or sort by
 * them: asking for it changes nothing. Only the staff filter by assignee, by
 * tags and by an overdue deadline, and sort by the next deadline (decision 0061);
 * everyone sees who each request is assigned to, as on its page.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param options - Filters, search, sort and page.
 * @returns The page of requests.
 * @throws {ServiceError} `not_found` when asked for a company the actor may not see, or for
 *   the internal requests by someone who isn't on the staff.
 */
export async function listRequests(
  ctx: ServiceContext,
  actor: Actor,
  options: ListRequestsOptions = {},
): Promise<Paged<RequestListItem>> {
  const {
    search,
    status,
    only,
    company: companyRef,
    type,
    priority,
    assignee,
    deadline,
    outcome,
    month,
    tags,
    ...table
  } = options;
  const state = requestTableState(actor, table);
  const filter: RequestStatusFilter = isRequestStatusFilter(status)
    ? status
    : DEFAULT_REQUEST_STATUS_FILTER;
  const where = await requestListCondition(ctx, actor, {
    search,
    statuses: isRequestStatus(only) ? [only] : statusesOfFilter(filter),
    company: companyRef,
    type,
    priority,
    assignee,
    deadline,
    outcome,
    month,
    tags,
  });
  const order = requestListOrder(state);

  const page = await paginate(
    state,
    async () =>
      firstRow(
        await ctx.db
          .select({ total: count() })
          .from(request)
          .leftJoin(company, eq(request.companyId, company.id))
          .where(where),
        'the request count',
      ).total,
    (limit, offset) =>
      ctx.db
        .select(requestListColumns)
        .from(request)
        .leftJoin(company, eq(request.companyId, company.id))
        .innerJoin(requestType, eq(request.type, requestType.key))
        .where(where)
        .orderBy(...order)
        .limit(limit)
        .offset(offset),
  );
  return { ...page, items: await loadRequestListItems(ctx, actor, page.items, { search }) };
}

/**
 * Loads what every request page shows that the staff chose: the prefix of
 * request numbers and the name the staff are shown with. Nothing here is
 * about one request or one person.
 *
 * @param ctx - Service context.
 * @returns The prefix, e.g. "AD", and the staff's name, e.g. "Adiutor".
 */
export async function getRequestSettings(
  ctx: Pick<ServiceContext, 'db'>,
): Promise<{ prefix: string; staffName: string }> {
  const [prefix, staffName] = await Promise.all([getRequestPrefix(ctx.db), getStaffName(ctx.db)]);
  return { prefix, staffName };
}

/**
 * Counts the open requests (status `open`: new or reopened, and not picked
 * up yet) of those the reader may see, for the staff's Requests tile. Internal requests
 * count for the staff; a deactivated company's requests never do.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @returns How many.
 */
export async function countOpenRequests(ctx: ServiceContext, actor: Actor): Promise<number> {
  const where = await requestListCondition(ctx, actor, { statuses: ['open'] });
  return firstRow(
    await ctx.db
      .select({ total: count() })
      .from(request)
      .leftJoin(company, eq(request.companyId, company.id))
      .where(where),
    'the open request count',
  ).total;
}

/**
 * Counts the requests still worked on that have an overdue SLA deadline
 * (decision 0061), of those the reader may see, for the staff's Overdue tile.
 * A deactivated company's deadlines stand still, so its requests never count.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @returns How many; 0 for anyone who doesn't see internal details (company users).
 */
export async function countOverdueRequests(ctx: ServiceContext, actor: Actor): Promise<number> {
  if (!requestScope(actor).internal) {
    return 0;
  }
  const where = await requestListCondition(ctx, actor, {
    statuses: ACTIVE_REQUEST_STATUSES,
    deadline: 'overdue',
  });
  return firstRow(
    await ctx.db
      .select({ total: count() })
      .from(request)
      .leftJoin(company, eq(request.companyId, company.id))
      .where(where),
    'the overdue request count',
  ).total;
}
