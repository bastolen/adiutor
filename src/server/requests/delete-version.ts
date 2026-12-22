/**
 * @file Deleting one earlier version of a request's edited text for good
 * (decision 0099), such as one that held a password someone edited out. The
 * version keeps its place, with who edited it and when, and loses its text:
 * how many versions a text has is what an edit is checked against, so that
 * two people never overwrite each other's.
 */
import { and, eq } from 'drizzle-orm';

import { request, requestTextVersion } from '@/db/schema';
import { idSchema } from '@/lib/validation';

import {
  assertMayDeleteForGood,
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { forgetCompanyCopies, lockCompanyCopies } from '../forget-company-copies';
import { getRequestAccess } from './access';
import { CHANGE_MOMENT } from './change';
import forgetKeptAnswers from './kept-answers';

/**
 * Deletes the text of one earlier version of a request's description, a
 * reply or an internal note, whatever the request's status and also at a
 * deactivated company. The text as it is now isn't touched.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `requests:delete` (staff Admins), and a confirmation
 *   with their second step from the last 15 minutes.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.version - The version's ID.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found` (a version of
 *   another request too), `forbidden`, `confirmation_required`, `rate_limited` past
 *   `RATE_LIMITS.deletionsPerUser`, `conflict` when it was deleted already
 *   (`errors.deletion.versionGone`).
 */
export default async function deleteRequestTextVersion(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; version: string },
): Promise<void> {
  assertNotSignedInAs(actor);
  const access = await getRequestAccess(ctx.db, actor, input.request);
  assertPermission(access.permissions, 'requests:delete');
  const version = idSchema.safeParse(input.version);
  if (!version.success) {
    throw notFoundError();
  }
  await assertMayDeleteForGood(ctx, actor);

  const companyId = access.company?.id ?? null;
  await ctx.db.transaction(async (tx) => {
    await assertStillManages(tx, actor, companyId, 'requests:delete', {
      internalRequest: companyId === null,
    });
    // Before the request's row: deleting an account holds it when it reaches the requests.
    await lockCompanyCopies(tx);
    // The request's row first, as every change to its texts locks it.
    const [locked] = await tx
      .select({ id: request.id, number: request.number })
      .from(request)
      .where(eq(request.id, access.request.id))
      .for('no key update');
    if (!locked) {
      throw notFoundError();
    }
    const ofRequest = and(
      eq(requestTextVersion.id, version.data),
      eq(requestTextVersion.requestId, locked.id),
    );
    const [found] = await tx
      .select({ deletedAt: requestTextVersion.deletedAt })
      .from(requestTextVersion)
      .where(ofRequest);
    if (!found) {
      throw notFoundError();
    }
    if (found.deletedAt !== null) {
      throw new ServiceError('conflict', 'errors.deletion.versionGone');
    }
    // A copy made before the edit has the text as it was.
    if (companyId !== null) {
      await forgetCompanyCopies(tx, companyId);
    }
    await tx
      .update(requestTextVersion)
      .set({ body: '', deletedAt: CHANGE_MOMENT })
      .where(ofRequest);
    // The API may still hold the answer to its raise, with the description as it was then.
    await forgetKeptAnswers(tx, [locked.id]);
    await recordEvent(
      ctx,
      {
        action: 'text_version_deleted',
        actorUserId: actor.id,
        targetUserId: null,
        companyId,
        details: { request: locked.number },
      },
      tx,
    );
  });
}
