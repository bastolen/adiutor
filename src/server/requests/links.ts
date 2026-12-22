/**
 * @file Related requests (decision 0077): the staff who work on requests link
 * two requests that belong together, such as a company's request and the
 * internal request that fixes it, and remove the link again. Only the staff
 * see links, so a link may join requests of different companies, or an
 * internal request. Each link made or removed is an entry in both requests'
 * history (`link`, only for the staff); it emails nobody and doesn't move
 * either request's last activity, like a tag. The webhooks that chose links
 * hear of it (decision 0046).
 */
import { and, asc, count, eq, isNull, or } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { company, request, requestEntry, requestLink } from '@/db/schema';
import { MAX_LINKS_PER_REQUEST } from '@/lib/input-rules';
import {
  type LinkChange,
  linkPair,
  parseRequestReference,
  type RequestStatus,
} from '@/lib/requests';
import { requestReferenceSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import { signedInAsWork } from '../signed-in-as';
import type { RequestAccess, RequestRow } from './access';
import { assertChangeLimit, CHANGE_MOMENT, changeTwoRequests, requestToChange } from './change';
import { tellWebhooksAbout } from './tell-webhooks';

/** A request linked to the one a page shows, as the staff see it there. */
export interface LinkedRequestView {
  /** Its number. */
  number: number;
  /** Its title. */
  title: string;
  /** Its status. */
  status: RequestStatus;
  /** Its company's name, or `null` for an internal request. */
  company: string | null;
  /**
   * Its company's ID, or `null` for an internal request: the staff's copy of a company's data
   * names a request of another company by its number only (decision 0103).
   */
  companyId: string | null;
}

/**
 * The requests linked to a request, by number. Only for the staff: the
 * caller checks that the reader has `requests:view-internal`.
 *
 * @param db - The database.
 * @param requestId - The request.
 * @returns The linked requests, lowest number first.
 */
export async function linkedRequests(
  db: DatabaseOrTransaction,
  requestId: string,
): Promise<LinkedRequestView[]> {
  return db
    .select({
      number: request.number,
      title: request.title,
      status: request.status,
      company: company.name,
      companyId: request.companyId,
    })
    .from(requestLink)
    .innerJoin(
      request,
      or(
        and(eq(requestLink.requestId, requestId), eq(request.id, requestLink.otherRequestId)),
        and(eq(requestLink.otherRequestId, requestId), eq(request.id, requestLink.requestId)),
      ),
    )
    .leftJoin(company, eq(company.id, request.companyId))
    .where(
      and(
        or(eq(requestLink.requestId, requestId), eq(requestLink.otherRequestId, requestId)),
        // A request of a company whose deletion has started is gone for everyone (decision 0104).
        isNull(company.deletionStartedAt),
      ),
    )
    .orderBy(asc(request.number));
}

/** The request a merged duplicate points to, as its page names it to every reader. */
export interface MergedIntoView {
  /** Its number. */
  number: number;
  /** Its title. */
  title: string;
}

/**
 * The request a duplicate was merged into (decision 0077). The two belong to
 * the same company, so whoever reads the duplicate reads it too.
 *
 * @param db - The database.
 * @param mergedIntoId - The request's `merged_into_id`.
 * @returns The original, or `null` when the request isn't merged.
 */
export async function mergedInto(
  db: DatabaseOrTransaction,
  mergedIntoId: string | null,
): Promise<MergedIntoView | null> {
  if (mergedIntoId === null) {
    return null;
  }
  const [found] = await db
    .select({ number: request.number, title: request.title })
    .from(request)
    .where(eq(request.id, mergedIntoId));
  return found ?? null;
}

/**
 * Finds the other request of a link the actor works on: by its number as
 * the staff typed it, with or without the prefix. A request the actor may
 * not see, or may not work on, is one there isn't.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param typed - What was typed.
 * @param unknown - The message for a request there isn't: one to link, or to merge into.
 * @returns The request, as `requestToChange` loads it.
 * @throws {ServiceError} `invalid` (`unknown`) when there's no such request for the actor, or
 *   when its company is deactivated.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
export async function otherRequestToChange(
  ctx: ServiceContext,
  actor: Actor,
  typed: string,
  unknown: 'errors.links.unknown' | 'errors.merge.unknown' = 'errors.links.unknown',
): Promise<RequestAccess> {
  const reference = requestReferenceSchema.parse(typed);
  const number = parseRequestReference(reference, await getRequestPrefix(ctx.db));
  if (number === null) {
    throw new ServiceError('invalid', unknown);
  }
  try {
    return await requestToChange(ctx, actor, String(number), 'requests:manage');
  } catch (error) {
    if (
      error instanceof ServiceError &&
      (error.code === 'not_found' || error.code === 'forbidden')
    ) {
      throw new ServiceError('invalid', unknown);
    }
    throw error;
  }
}

/**
 * How many requests a request is linked to.
 *
 * @param tx - The change's transaction.
 * @param requestId - The request.
 * @returns The count.
 */
async function linkCount(tx: DatabaseTransaction, requestId: string): Promise<number> {
  const [counted] = await tx
    .select({ links: count() })
    .from(requestLink)
    .where(or(eq(requestLink.requestId, requestId), eq(requestLink.otherRequestId, requestId)));
  return counted?.links ?? 0;
}

/**
 * Records a link made or removed in both requests' history, and tells the
 * webhooks that chose links about each (`tellWebhooksAbout`).
 *
 * @param tx - The change's transaction.
 * @param actor - Who did it (a staff member signed in as them is recorded too).
 * @param pair - The two requests, locked.
 * @param change - Whether they were linked or unlinked.
 */
async function recordLinkChange(
  tx: DatabaseTransaction,
  actor: Actor,
  pair: readonly [RequestRow, RequestRow],
  change: LinkChange,
): Promise<void> {
  const [one, other] = pair;
  const entries = await tx
    .insert(requestEntry)
    .values(
      (
        [
          [one, other],
          [other, one],
        ] as const
      ).map(([on, about]) => ({
        requestId: on.id,
        kind: 'link' as const,
        authorId: actor.id,
        authorSide: 'staff' as const,
        ...signedInAsWork(actor),
        relatedRequestId: about.id,
        toValue: change,
        createdAt: CHANGE_MOMENT,
      })),
    )
    .returning({ id: requestEntry.id, requestId: requestEntry.requestId });
  await tellWebhooksAbout(
    tx,
    pair.map((locked) => ({
      requestId: locked.id,
      typeKey: locked.type,
      news: entries
        .filter(({ requestId }) => requestId === locked.id)
        .map(({ id }) => ({ event: 'links' as const, entryId: id })),
    })),
  );
}

/**
 * Loads and checks both requests of a link: the one whose page it's made on,
 * and the other, by the number typed. Both need `requests:manage`, neither
 * may be in a deactivated company, and they must be two requests. Counts the
 * change against the actor's limit.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.other - The other request's number, as typed.
 * @returns Both requests.
 * @throws {ServiceError} As {@link linkRequests} says.
 */
async function linkPairToChange(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; other: string },
): Promise<[RequestAccess, RequestAccess]> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const other = await otherRequestToChange(ctx, actor, input.other);
  if (other.request.id === access.request.id) {
    throw new ServiceError('invalid', 'errors.links.self');
  }
  await assertChangeLimit(ctx, actor);
  return [access, other];
}

/**
 * Links a request to another, as related. Linking two that are linked
 * already changes nothing. Either may hold at most `MAX_LINKS_PER_REQUEST`
 * links (`errors.links.tooMany`). Both requests get an entry in their
 * history, which only the staff see; their last activity stays.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in both requests' companies.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.other - The other request's number, with or without the prefix ("AD-12", "12").
 * @returns Whether anything changed, and the other request's number.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request, `forbidden` without `requests:manage`,
 *   `invalid` when a company is deactivated, there's no other request by that number that the
 *   actor works on (`errors.links.unknown`), it's the same request (`errors.links.self`) or one
 *   would hold too many links (`errors.links.tooMany`), `rate_limited` when the actor has
 *   changed requests too often (`RATE_LIMITS.requestChangesPerUser`).
 * @throws {ZodError} When nothing, or too much, was typed for the other request.
 */
export async function linkRequests(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; other: string },
): Promise<{ changed: boolean; number: number }> {
  const [access, other] = await linkPairToChange(ctx, actor, input);
  return changeTwoRequests(
    ctx,
    actor,
    access,
    other,
    'requests:manage',
    async (tx, locked, lockedOther) => {
      const [first, second] = linkPair(locked.id, lockedOther.id);
      const [existing] = await tx
        .select({ id: requestLink.id })
        .from(requestLink)
        .where(and(eq(requestLink.requestId, first), eq(requestLink.otherRequestId, second)));
      if (existing) {
        return { changed: false, number: lockedOther.number };
      }
      // One after the other: the transaction runs one query at a time.
      const counts = [await linkCount(tx, locked.id), await linkCount(tx, lockedOther.id)];
      if (counts.some((links) => links >= MAX_LINKS_PER_REQUEST)) {
        throw new ServiceError('invalid', 'errors.links.tooMany', {
          maximum: MAX_LINKS_PER_REQUEST,
        });
      }
      await tx
        .insert(requestLink)
        .values({ requestId: first, otherRequestId: second, createdAt: CHANGE_MOMENT });
      await recordLinkChange(tx, actor, [locked, lockedOther], 'linked');
      return { changed: true, number: lockedOther.number };
    },
  );
}

/**
 * Removes the link between two requests. Two that aren't linked (anymore)
 * stay as they are. Both requests get an entry in their history, which only
 * the staff see; their last activity stays.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in both requests' companies.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.other - The other request's number, with or without the prefix.
 * @returns Whether anything changed, and the other request's number.
 * @throws {ServiceError} As {@link linkRequests} says, but never `errors.links.tooMany`.
 * @throws {ZodError} When nothing, or too much, was given for the other request.
 */
export async function unlinkRequests(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; other: string },
): Promise<{ changed: boolean; number: number }> {
  const [access, other] = await linkPairToChange(ctx, actor, input);
  return changeTwoRequests(
    ctx,
    actor,
    access,
    other,
    'requests:manage',
    async (tx, locked, lockedOther) => {
      const [first, second] = linkPair(locked.id, lockedOther.id);
      const removed = await tx
        .delete(requestLink)
        .where(and(eq(requestLink.requestId, first), eq(requestLink.otherRequestId, second)))
        .returning({ id: requestLink.id });
      if (removed.length === 0) {
        return { changed: false, number: lockedOther.number };
      }
      await recordLinkChange(tx, actor, [locked, lockedOther], 'unlinked');
      return { changed: true, number: lockedOther.number };
    },
  );
}
