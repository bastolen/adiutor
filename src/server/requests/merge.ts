/**
 * @file Merging a duplicate into the request it repeats (decision 0077): the
 * staff who work on requests close the duplicate as cancelled, with a pointer
 * to the original, so the conversation goes on in one place. The duplicate
 * keeps its texts and files; its people are subscribed to the original. Both
 * requests get a `merge` entry, which everyone who reads them sees. The
 * duplicate's people are told by one email that it was merged (in place of
 * its status change), nobody on the original is emailed, and the webhooks
 * hear of the status change and of the merge (`links`).
 */
import { eq } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { request, requestEntry } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { type MergeSide, mergeRefusal } from '@/lib/requests';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';
import type { RequestRow } from './access';
import {
  assertChangeLimit,
  CHANGE_MOMENT,
  changeTwoRequests,
  recordStatusChange,
  requestToChange,
} from './change';
import { otherRequestToChange } from './links';
import { loadPeopleOn, subscribable } from './participants';
import { subscribeAutomatically } from './subscribers';
import { tellPeopleOnRequest } from './tell-people';
import { tellWebhooksAbout } from './tell-webhooks';

/** The message that explains each refusal of a merge. */
const REFUSALS = {
  self: 'errors.merge.self',
  otherCompany: 'errors.merge.otherCompany',
  closed: 'errors.merge.closed',
  target: 'errors.merge.target',
} as const;

/**
 * Records one side of a merge in a request's history.
 *
 * @param tx - The change's transaction.
 * @param actor - Who merged (a staff member signed in as them is recorded too).
 * @param on - The request whose history gets the entry.
 * @param about - The other request.
 * @param side - Which side `on` was: merged `into` the other, or the other merged into it (`from`).
 * @returns The entry's ID.
 */
async function recordMergeSide(
  tx: DatabaseTransaction,
  actor: Actor,
  on: RequestRow,
  about: RequestRow,
  side: MergeSide,
): Promise<string> {
  const entry = firstRow(
    await tx
      .insert(requestEntry)
      .values({
        requestId: on.id,
        kind: 'merge',
        authorId: actor.id,
        authorSide: 'staff',
        ...signedInAsWork(actor),
        relatedRequestId: about.id,
        toValue: side,
        createdAt: CHANGE_MOMENT,
      })
      .returning({ id: requestEntry.id }),
    'the merge entry',
  );
  return entry.id;
}

/**
 * Merges a duplicate into the request it repeats. The duplicate must still
 * be worked on (so it counts as cancelled in Reports) and belong to the same
 * company as the original (or both be internal), and the original must not
 * itself be merged; the original may have any status.
 *
 * In one transaction that locks both requests: the duplicate is cancelled
 * (an ordinary status change, so SLAs and Reports see it) and points to the
 * original, as do the requests that were merged into it before, both get a
 * `merge` entry, the original's last activity moves,
 * and the people on the duplicate who can read the original are subscribed
 * to it (without an entry, like any subscription). Those people are found
 * before the transaction and locked with the actor before the requests, so a
 * change of their access, which holds their row and then waits for a
 * request's, takes turns with the merge instead of deadlocking.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:manage` in the requests' company.
 * @param input - Form input.
 * @param input.request - The duplicate's number or ID.
 * @param input.into - The original's number, with or without the prefix ("AD-12", "12").
 * @returns The original's number.
 * @throws {ServiceError} `signed_in_as` when the sign-in as the actor ended meanwhile,
 *   `not_found` when the actor may not see the request, `forbidden` without `requests:manage`,
 *   `invalid` when the company is deactivated, there's no request by that number that the actor
 *   works on (`errors.merge.unknown`), or the merge is refused (`errors.merge.*`), `rate_limited`
 *   when the actor has changed requests too often (`RATE_LIMITS.requestChangesPerUser`).
 * @throws {ZodError} When nothing, or too much, was typed for the original.
 */
export default async function mergeRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; into: string },
): Promise<{ number: number }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:manage');
  const into = await otherRequestToChange(ctx, actor, input.into, 'errors.merge.unknown');
  await assertChangeLimit(ctx, actor);
  // The duplicate's people, who follow the original from then on: locked with the actor before the
  // requests, since their subscriptions point at their rows. Someone who joins the duplicate
  // meanwhile still follows it, but isn't carried over.
  const peopleFirst = await loadPeopleOn(ctx.db, {
    id: access.request.id,
    companyId: access.company?.id ?? null,
  });
  return changeTwoRequests(
    ctx,
    actor,
    access,
    into,
    'requests:manage',
    async (tx, duplicate, original) => {
      const refusal = mergeRefusal(duplicate, original);
      if (refusal !== null) {
        throw new ServiceError('invalid', REFUSALS[refusal]);
      }
      const statusEntry = await recordStatusChange(tx, duplicate, 'cancelled', actor, 'staff');
      await tx
        .update(request)
        .set({ mergedIntoId: original.id })
        .where(eq(request.id, duplicate.id));
      // The requests merged into the duplicate before point on to the original, so no merge points
      // to a request that points on. Their history keeps where they were merged.
      await tx
        .update(request)
        .set({ mergedIntoId: original.id })
        .where(eq(request.mergedIntoId, duplicate.id));
      const intoEntry = await recordMergeSide(tx, actor, duplicate, original, 'into');
      const fromEntry = await recordMergeSide(tx, actor, original, duplicate, 'from');
      await tx
        .update(request)
        .set({ lastActivityAt: CHANGE_MOMENT })
        .where(eq(request.id, original.id));

      // The duplicate's people, before anyone is added to the original: they hear of the merge.
      await tellPeopleOnRequest(tx, { request: duplicate, actorId: actor.id }, [
        { event: 'merged', entryId: intoEntry },
      ]);
      const lockedFirst = new Set(peopleFirst);
      const people = (await loadPeopleOn(tx, duplicate)).filter((id) => lockedFirst.has(id));
      const readers = await subscribable(tx, original.companyId, people);
      await subscribeAutomatically(
        tx,
        original.id,
        readers.map(({ id }) => id),
      );
      await tellWebhooksAbout(tx, [
        {
          requestId: duplicate.id,
          typeKey: duplicate.type,
          news: [
            { event: 'status', entryId: statusEntry },
            { event: 'links', entryId: intoEntry },
          ],
        },
        {
          requestId: original.id,
          typeKey: original.type,
          news: [{ event: 'links', entryId: fromEntry }],
        },
      ]);
      return { number: original.number };
    },
    { alsoLock: peopleFirst },
  );
}
