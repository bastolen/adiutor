/**
 * @file Rating a request (decision 0079): someone at the company who takes
 * part in its requests rates it from one to five stars while it's done, with
 * a comment if they like, and may change the rating while it's done. A
 * request has one rating (`request_rating`); each rating and each change is
 * also a `rating` entry in its history, which every reader sees. The staff
 * on the request are emailed about it, nobody at the company is, and the
 * webhooks that chose ratings hear of it. Rating is request work, so a staff
 * member signed in as the user may do it (decision 0028).
 */
import { eq } from 'drizzle-orm';

import { request, requestEntry, requestRating } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { isRatingStars, mayRate, type RatingStars } from '@/lib/requests';
import { ratingCommentSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, ServiceError } from '../errors';
import { signedInAsWork } from '../signed-in-as';
import { assertChangeLimit, CHANGE_MOMENT, changeRequest, requestToChange } from './change';
import { assertRatingsOn, readRatingsEnabled } from './ratings-setting';
import { tellStaffOfRating } from './tell-people';
import { tellWebhooks } from './tell-webhooks';

/**
 * Rates a request, or changes its rating, for an Admin or a Client of its
 * company while it's done (`mayRate`). Only a real change is saved: the same
 * stars and comment again change nothing. Each change leaves a `rating`
 * entry, from the stars it replaced to the new ones (the same stars for a
 * changed comment), moves the request's last activity, is emailed to the
 * staff on the request (`tellStaffOfRating`) and is news for the webhooks
 * that chose ratings.
 *
 * Whether it's still done is checked again on the request as it's locked:
 * reopened meanwhile, nothing changes and the caller is told so.
 *
 * @param ctx - Service context.
 * @param actor - The acting user: someone at the company who takes part.
 * @param input - Form input.
 * @param input.request - The request's number or ID.
 * @param input.stars - The stars, from one to five.
 * @param input.comment - The comment; empty for none.
 * @returns Whether the rating changed.
 * @throws {ServiceError} `not_found` when the actor may not see the request, `forbidden` when
 *   they may not rate (a Watcher, the staff, an internal request), `invalid` while ratings are
 *   off (`errors.ratings.off`), for stars that aren't one to five (`errors.ratings.stars`) or
 *   when the company is deactivated, `rate_limited` past `RATE_LIMITS.requestChangesPerUser`,
 *   `conflict` when the request isn't done (`errors.ratings.notDone`), `signed_in_as` when a
 *   sign-in as the actor ended meanwhile.
 * @throws {ZodError} When the comment is too long.
 */
export default async function rateRequest(
  ctx: ServiceContext,
  actor: Actor,
  input: { request: string; stars: number; comment: string },
): Promise<{ changed: boolean }> {
  const access = await requestToChange(ctx, actor, input.request, 'requests:contribute');
  const { permissions } = access;
  const place = access.company ? 'company' : 'internal';
  // Watchers, the staff and internal requests never rate; the status is checked when locked.
  if (!mayRate(permissions, 'done', place)) {
    throw forbiddenError();
  }
  assertRatingsOn(await readRatingsEnabled(ctx.db));
  if (!isRatingStars(input.stars)) {
    throw new ServiceError('invalid', 'errors.ratings.stars');
  }
  const stars: RatingStars = input.stars;
  const comment = ratingCommentSchema.parse(input.comment) || null;
  await assertChangeLimit(ctx, actor);

  return changeRequest(ctx, actor, access, 'requests:contribute', async (tx, locked) => {
    if (!mayRate(permissions, locked.status, place)) {
      throw new ServiceError('conflict', 'errors.ratings.notDone');
    }
    // Turned off meanwhile: read again in the change's transaction.
    assertRatingsOn(await readRatingsEnabled(tx));
    const [before] = await tx
      .select({ stars: requestRating.stars, comment: requestRating.comment })
      .from(requestRating)
      .where(eq(requestRating.requestId, locked.id));
    if (before && before.stars === stars && before.comment === comment) {
      return { changed: false };
    }
    const rated = {
      stars,
      comment,
      ratedById: actor.id,
      ...signedInAsWork(actor),
      ratedAt: CHANGE_MOMENT,
    };
    await tx
      .insert(requestRating)
      .values({ requestId: locked.id, ...rated })
      .onConflictDoUpdate({ target: requestRating.requestId, set: rated });
    const entry = firstRow(
      await tx
        .insert(requestEntry)
        .values({
          requestId: locked.id,
          kind: 'rating',
          authorId: actor.id,
          authorSide: 'company',
          ...signedInAsWork(actor),
          fromValue: before ? String(before.stars) : null,
          toValue: String(stars),
          createdAt: CHANGE_MOMENT,
        })
        .returning({ id: requestEntry.id }),
      'the rating entry',
    );
    await tx
      .update(request)
      .set({ lastActivityAt: CHANGE_MOMENT })
      .where(eq(request.id, locked.id));
    await tellStaffOfRating(tx, locked, entry.id);
    await tellWebhooks(tx, { requestId: locked.id, typeKey: locked.type }, [
      { event: 'ratings', entryId: entry.id },
    ]);
    return { changed: true };
  });
}
