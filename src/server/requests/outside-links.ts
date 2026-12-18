/**
 * @file What code outside the requests module may learn of a request and do
 * with it, for the one that links requests to other records
 * (`src/server/request-tasks/`): find a request the actor may link, by its
 * number as typed or as its page names it; check that again and lock the
 * request's row inside the other record's change; read which of a list of
 * requests the reader may read; and a request's title and description as a
 * new text. Linking a request asks for the staff's request work
 * (`requests:manage`): only the staff link requests to anything.
 *
 * None of it knows what a request is linked to, and none of it writes to a
 * request: a link is the other record's, and leaves nothing in the request's
 * history, its emails or its webhooks.
 */
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { company, request, requestMention, user } from '@/db/schema';
import { getStaffPermissionsInCompanies } from '@/lib/authz/permissions';
import { literalMarkdown } from '@/lib/incoming-mail';
import {
  cleanMultilineText,
  formatRequestNumber,
  mentionsAsText,
  nameStoredMentions,
  type RequestAudience,
  type RequestStatus,
} from '@/lib/requests';

import { assertStillManages } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { companyDeactivatedError, forbiddenError, ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import getStaffName from '../people/staff-name';
import { withoutStaffPageLinksToEdit } from '../staff-links';
import {
  getRequestAccess,
  permissionsIn,
  requestAudienceIn,
  type RequestAccess,
  requestScope,
  visibleRequests,
} from './access';
import { requestToChange } from './change';
import { mentionName, type TextMention } from './edits';
import { otherRequestToChange } from './links';

/** A request the actor may link, as checked when it was loaded. */
export interface LinkableRequest {
  /** Its ID. */
  id: string;
  /** Its company's ID, or `null` for an internal request. */
  companyId: string | null;
  /** Its number. */
  number: number;
  /** Its number with the prefix ("AD-142"), for the page and a refusal to name it. */
  reference: string;
}

/**
 * The request a check let through, as the link needs it.
 *
 * @param ctx - Service context.
 * @param access - The request, as `requestToChange` loaded it.
 * @returns The request to link.
 */
async function linkable(ctx: ServiceContext, access: RequestAccess): Promise<LinkableRequest> {
  return {
    id: access.request.id,
    companyId: access.request.companyId,
    number: access.request.number,
    reference: formatRequestNumber(await getRequestPrefix(ctx.db), access.request.number),
  };
}

/**
 * Whether the actor may link requests to other records at all: the staff
 * who work on requests (`requests:manage` from their staff role), not while
 * signed in as someone. Which request they may link is checked for each one.
 *
 * @param actor - The acting user.
 * @returns Whether they may.
 */
export function mayLinkRequests(actor: Actor): boolean {
  return !actor.signedInAs && getStaffPermissionsInCompanies(actor).has('requests:manage');
}

/**
 * Refuses an actor who may not link requests to other records at all
 * ({@link mayLinkRequests}), before any request is looked up.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `forbidden`.
 */
export function assertMayLinkRequests(actor: Actor): void {
  if (!mayLinkRequests(actor)) {
    throw forbiddenError();
  }
}

/**
 * Finds a request the actor may link, by its number as they typed it, with
 * or without the prefix. A request they may not see or work on, or whose
 * company is deactivated, is one there isn't.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param typed - What was typed: "142", "#142" or "AD-142".
 * @returns The request.
 * @throws {ServiceError} `invalid` (`errors.links.unknown`) when there's no such request for
 *   the actor, `invalid` (`errors.companyDeactivated`) when its company is deactivated.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
export async function requestToLink(
  ctx: ServiceContext,
  actor: Actor,
  typed: string,
): Promise<LinkableRequest> {
  return linkable(ctx, await otherRequestToChange(ctx, actor, typed));
}

/**
 * Loads the request a page shows to link something to it, by its number or
 * ID: like a change to the request, it needs `requests:manage` there and an
 * active company.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The request's number or ID.
 * @returns The request.
 * @throws {ServiceError} `not_found` when the actor may not see it, `forbidden` without
 *   `requests:manage`, `invalid` when its company is deactivated.
 */
export async function requestPageToLink(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<LinkableRequest> {
  return linkable(ctx, await requestToChange(ctx, actor, ref, 'requests:manage'));
}

/**
 * Checks again, inside another record's change, that the actor may still
 * link the request, and locks its row `FOR NO KEY UPDATE`, so the links it
 * counts hold until the change commits. The change has the actor's `user`
 * row locked already (step 2 of "Lock order"), which this takes again; the
 * company is read, never locked. The request's row comes last: a change to
 * a request never locks another record, so it never waits the other way.
 *
 * @param tx - The other record's change.
 * @param actor - The acting user.
 * @param found - The request, as {@link requestToLink} or {@link requestPageToLink} found it.
 * @throws {ServiceError} `forbidden` when the actor lost `requests:manage`, `invalid`
 *   (`errors.companyDeactivated`) when the company was deactivated meanwhile (the staff keep
 *   their permissions in it, so the check is this one's), `not_found` when the company is gone,
 *   `invalid` (`errors.links.unknown`) when the request is.
 */
export async function lockRequestToLink(
  tx: DatabaseTransaction,
  actor: Actor,
  found: LinkableRequest,
): Promise<void> {
  const { companyDeactivatedAt } = await assertStillManages(
    tx,
    actor,
    found.companyId,
    'requests:manage',
    { asStaff: true, internalRequest: found.companyId === null },
  );
  if (companyDeactivatedAt) {
    throw companyDeactivatedError();
  }
  const [locked] = await tx
    .select({ id: request.id })
    .from(request)
    .where(eq(request.id, found.id))
    .for('no key update');
  if (!locked) {
    throw new ServiceError('invalid', 'errors.links.unknown');
  }
}

/** A request linked to another record, as someone who reads it sees it there. */
export interface RequestSeenElsewhere {
  /** Its ID, for the link it belongs to. */
  id: string;
  /** Its number. */
  number: number;
  /** Its title. */
  title: string;
  /** Its status. */
  status: RequestStatus;
  /** How its status speaks to the reader (`StatusBadge`). */
  audience: RequestAudience;
  /** Its company's name for the staff (`null` for an internal request); `null` for everyone else. */
  company: string | null;
  /**
   * Whether the reader may change its links ({@link mayLinkRequests}, with
   * `requests:manage` there: an active company).
   */
  mayLink: boolean;
}

/** The requests of a list that someone may read, as they see them. */
export interface RequestsSeenElsewhere {
  /** The request prefix, to show their numbers. */
  prefix: string;
  /** Whether the reader is one of the staff, who see each request's company. */
  staff: boolean;
  /** The requests they may read, lowest number first. */
  requests: RequestSeenElsewhere[];
}

/**
 * Reads which of a list of requests the reader may read, as they see them:
 * every one for the staff, their active companies' for the people at a
 * company, never an internal request for them. Those they may not read are
 * left out, so a link to one shows nothing of it.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param ids - The requests.
 * @returns The ones they may read, with the prefix.
 */
export async function readableRequests(
  ctx: ServiceContext,
  actor: Actor,
  ids: readonly string[],
): Promise<RequestsSeenElsewhere> {
  const scope = requestScope(actor);
  const prefix = await getRequestPrefix(ctx.db);
  if (ids.length === 0) {
    return { prefix, staff: scope.everyCompany, requests: [] };
  }
  const rows = await ctx.db
    .select({
      id: request.id,
      number: request.number,
      title: request.title,
      status: request.status,
      companyId: request.companyId,
      companyName: company.name,
      deactivatedAt: company.deactivatedAt,
    })
    .from(request)
    .leftJoin(company, eq(company.id, request.companyId))
    .where(and(inArray(request.id, [...ids]), visibleRequests(scope)))
    .orderBy(asc(request.number));
  const links = mayLinkRequests(actor);
  return {
    prefix,
    staff: scope.everyCompany,
    requests: rows.map(({ companyId, companyName, deactivatedAt, ...row }) => {
      const state = companyId === null ? null : { id: companyId, deactivatedAt };
      return {
        ...row,
        audience: requestAudienceIn(actor, state),
        company: scope.everyCompany ? companyName : null,
        // Nobody changes a deactivated company's requests, links included.
        mayLink: links && !deactivatedAt && permissionsIn(actor, state).has('requests:manage'),
      };
    }),
  };
}

/**
 * Loads a request its page shows, for what's linked to it: who may read it,
 * and whether the reader may change its links.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param ref - The request's number or ID.
 * @returns Its ID, and whether the reader may link to it ({@link mayLinkRequests}, with
 *   `requests:manage` there).
 * @throws {ServiceError} `not_found` when the reader may not see it.
 */
export async function readableRequest(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<{ id: string; mayLink: boolean }> {
  const access = await getRequestAccess(ctx.db, actor, ref);
  return {
    id: access.request.id,
    mayLink:
      mayLinkRequests(actor) &&
      access.permissions.has('requests:manage') &&
      !access.company?.deactivatedAt,
  };
}

/**
 * A request's title and description as a new text that others will read,
 * for the actor to check and change before it's stored: each mention as an
 * "@" and the name as text (never a marker or a key, so nobody is mentioned
 * by it), a link to one of the staff's pages as its text, and a description
 * written as plain text in Markdown that shows it as it is.
 *
 * @param ctx - Service context.
 * @param found - The request, as {@link requestToLink} found it.
 * @returns Its title and description, and whether it's an internal request, which only the staff
 *   read.
 */
export async function requestAsNewText(
  ctx: ServiceContext,
  found: LinkableRequest,
): Promise<{ title: string; description: string; internal: boolean }> {
  const [row] = await ctx.db
    .select({
      title: request.title,
      description: request.description,
      format: request.descriptionFormat,
      companyName: company.name,
    })
    .from(request)
    .leftJoin(company, eq(company.id, request.companyId))
    .where(eq(request.id, found.id));
  if (!row) {
    throw new ServiceError('invalid', 'errors.links.unknown');
  }
  const mentions: TextMention[] = await ctx.db
    .select({
      id: requestMention.id,
      side: requestMention.side,
      person: { id: user.id, name: user.name },
    })
    .from(requestMention)
    .leftJoin(user, eq(requestMention.userId, user.id))
    .where(and(eq(requestMention.requestId, found.id), isNull(requestMention.entryId)));
  const staff = await getStaffName(ctx.db);
  // An internal request has nobody on the company's side to name.
  const names = { company: row.companyName ?? staff, staff };
  const byId = new Map(mentions.map((mention) => [mention.id, mention]));
  const plain = row.format === 'plain';
  // A name is text, also in Markdown; a plain description is made literal as a whole below.
  const named = nameStoredMentions(row.description, (id) => {
    const mention = byId.get(id);
    if (!mention) {
      return null;
    }
    const name = mentionName(mention, names);
    return plain ? name : literalMarkdown(name);
  });
  // What's left of a mention (a stored one without its row, or one written as a key that named
  // nobody, which a task's text would read as someone in the project) becomes its text.
  const text = mentionsAsText(named);
  return {
    title: row.title,
    description: plain
      ? literalMarkdown(cleanMultilineText(text))
      : withoutStaffPageLinksToEdit(text, ctx.baseUrl),
    internal: found.companyId === null,
  };
}
