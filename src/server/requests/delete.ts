/**
 * @file Deleting a request for good (decision 0099): a staff Admin takes it
 * away with everything on it, at once and without a way back. What stays is
 * its logged time, without the request or what was done, so a company's
 * balance and the hours report don't change; the webhooks' deliveries,
 * without the request; and an audit event with its number, never its title.
 */
import { and, asc, eq, isNotNull, or } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { heldMail, request, requestTime, webhookDelivery } from '@/db/schema';
import { parseRequestReference } from '@/lib/requests';
import { requestReferenceSchema } from '@/lib/validation';

import {
  assertMayDeleteForGood,
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
} from '../access';
import type { Actor } from '../actor';
import { noteDeletedFiles } from '../attachments';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import {
  forgetCompanyCopies,
  forgetStaffCopiesNaming,
  lockCompanyCopies,
} from '../forget-company-copies';
import getRequestPrefix from '../people/request-prefix';
import { getRequestAccess } from './access';
import forgetKeptAnswers from './kept-answers';

/**
 * Keeps the time logged on a request that's about to be deleted: each entry
 * that still counts for something loses its request and what was done, and
 * says what the request was and whose. Removed entries counted for nothing,
 * so they go with the request, and every entry's versions with its history.
 * An answer the API keeps about the request or its time loses its text too.
 *
 * @param tx - The deletion's transaction, with the request locked.
 * @param locked - The request.
 * @param locked.id - Its ID.
 * @param locked.companyId - Its company; `null` for an internal request.
 */
async function keepTime(
  tx: DatabaseTransaction,
  locked: { id: string; companyId: string | null },
): Promise<void> {
  const entries = await tx
    .select({ id: requestTime.id })
    .from(requestTime)
    .where(eq(requestTime.requestId, locked.id));
  await forgetKeptAnswers(tx, [locked.id, ...entries.map(({ id }) => id)]);
  await tx
    .delete(requestTime)
    .where(and(eq(requestTime.requestId, locked.id), isNotNull(requestTime.removedAt)));
  await tx
    .update(requestTime)
    .set({
      requestId: null,
      deletedFrom: locked.companyId === null ? 'internal' : 'company',
      companyId: locked.companyId,
      description: '',
    })
    .where(eq(requestTime.requestId, locked.id));
}

/**
 * Deletes a locked request with everything on it, and settles what stays:
 * its company's copies of its data, which are thrown away since they can hold
 * it (`forgetCompanyCopies`), its logged time ({@link keepTime}), its files, noted for the job that
 * deletes them, the held mail it was raised from or that was added to it,
 * and the webhooks' deliveries about it, of which those still waiting are
 * cancelled. Everything else goes with the row: the foreign keys to it
 * cascade, or, for a link or merge named in another request's history,
 * empty.
 *
 * @param tx - The deletion's transaction, with the request locked `FOR UPDATE`.
 * @param locked - The request.
 * @param locked.id - Its ID.
 * @param locked.companyId - Its company; `null` for an internal request.
 */
export async function eraseRequest(
  tx: DatabaseTransaction,
  locked: { id: string; companyId: string | null },
): Promise<void> {
  // Before anything goes: a step of a copy that's storing locks the files it names.
  if (locked.companyId !== null) {
    await forgetCompanyCopies(tx, locked.companyId);
  }
  // The staff's copies of other companies may name it by its number (decision 0103).
  await forgetStaffCopiesNaming(tx, locked.id);
  await keepTime(tx, locked);
  await noteDeletedFiles(tx, { requestId: locked.id });
  await tx.delete(heldMail).where(eq(heldMail.raisedRequestId, locked.id));
  await tx
    .update(webhookDelivery)
    .set({ status: 'cancelled', nextAttemptAt: null })
    .where(and(eq(webhookDelivery.requestId, locked.id), eq(webhookDelivery.status, 'pending')));
  await tx.delete(request).where(eq(request.id, locked.id));
}

/**
 * Deletes the next few requests of a company that's being deleted for good
 * (decision 0104), oldest first, each as {@link eraseRequest} deletes one.
 * No audit event per request: the company's deletion records one for all.
 * The caller holds the company's row, which says its deletion has started.
 *
 * @param tx - The transaction of this few, after the company's row.
 * @param companyId - The company.
 * @param limit - How many at most.
 * @returns How many it deleted; `0` once the company has none left.
 */
export async function eraseNextRequestsOf(
  tx: DatabaseTransaction,
  companyId: string,
  limit: number,
): Promise<number> {
  // Before any request's row (step 6 of "Lock order"), as deleting one request takes it.
  await lockCompanyCopies(tx);
  const locked = await tx
    .select({ id: request.id, companyId: request.companyId })
    .from(request)
    .where(eq(request.companyId, companyId))
    .orderBy(asc(request.id))
    .limit(limit)
    .for('update');
  for (const row of locked) {
    // eslint-disable-next-line no-await-in-loop -- one query at a time in a transaction
    await eraseRequest(tx, row);
  }
  return locked.length;
}

/**
 * Deletes a request for good, whatever its status and also at a deactivated
 * company, whose data is what someone may ask to have deleted. Nobody is
 * emailed and no webhook hears of it. Its number is never used again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:delete` (staff Admins), and a confirmation
 *   with their second step from the last 15 minutes.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.confirmNumber - Its number as they typed it to confirm, with or without the prefix.
 * @returns The number of the deleted request.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found`, `forbidden`,
 *   `invalid` when the number typed isn't the request's (`errors.deletion.wrongNumber`),
 *   `confirmation_required`, `rate_limited` past `RATE_LIMITS.deletionsPerUser`.
 * @throws {ZodError} When no number was typed, or something far too long.
 */
export default async function deleteRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; confirmNumber: string },
): Promise<{ number: number }> {
  assertNotSignedInAs(actor);
  const access = await getRequestAccess(ctx.db, actor, input.request);
  assertPermission(access.permissions, 'requests:delete');
  const typed = requestReferenceSchema.parse(input.confirmNumber);
  if (parseRequestReference(typed, await getRequestPrefix(ctx.db)) !== access.request.number) {
    throw new ServiceError('invalid', 'errors.deletion.wrongNumber');
  }
  await assertMayDeleteForGood(ctx, actor);

  const { id } = access.request;
  const companyId = access.company?.id ?? null;
  await ctx.db.transaction(async (tx) => {
    await assertStillManages(tx, actor, companyId, 'requests:delete', {
      internalRequest: companyId === null,
    });
    // Before the request's row: deleting an account holds it when it reaches the requests.
    await lockCompanyCopies(tx);
    // The duplicates merged into it lose where they went, so they're locked too, in ID order as
    // a merge locks its two requests.
    const rows = await tx
      .select({ id: request.id, number: request.number, companyId: request.companyId })
      .from(request)
      .where(or(eq(request.id, id), eq(request.mergedIntoId, id)))
      .orderBy(asc(request.id))
      .for('update');
    const locked = rows.find((row) => row.id === id);
    if (!locked) {
      throw notFoundError();
    }
    await eraseRequest(tx, locked);
    await recordEvent(
      ctx,
      {
        action: 'request_deleted',
        actorUserId: actor.id,
        targetUserId: null,
        companyId: locked.companyId,
        details: { request: locked.number },
      },
      tx,
    );
  });
  return { number: access.request.number };
}
