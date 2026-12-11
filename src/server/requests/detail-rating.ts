/**
 * @file A request's rating as its page shows it (decision 0078): the stars,
 * the comment and who rated, for every reader of the request, while ratings
 * are on.
 */
import { eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { requestRating, user } from '@/db/schema';
import { isRatingStars, type RatingStars } from '@/lib/requests';

/** A request's rating, as it's stored, with who rated by name. */
export interface RatingRow {
  /** The stars, from one to five. */
  stars: RatingStars;
  /** The comment; `null` without one. */
  comment: string | null;
  /** When it was rated last. */
  ratedAt: Date;
  /** Who rated it last; `null` once their account is deleted. */
  ratedBy: { id: string | null; name: string | null };
}

/**
 * Loads a request's rating.
 *
 * @param db - The database.
 * @param requestId - The request.
 * @returns Its rating, or `null` when it has none.
 */
export async function loadRating(
  db: DatabaseOrTransaction,
  requestId: string,
): Promise<RatingRow | null> {
  const [found] = await db
    .select({
      stars: requestRating.stars,
      comment: requestRating.comment,
      ratedAt: requestRating.ratedAt,
      ratedById: requestRating.ratedById,
      ratedByName: user.name,
    })
    .from(requestRating)
    .leftJoin(user, eq(user.id, requestRating.ratedById))
    .where(eq(requestRating.requestId, requestId));
  if (!found || !isRatingStars(found.stars)) {
    return null;
  }
  return {
    stars: found.stars,
    comment: found.comment,
    ratedAt: found.ratedAt,
    ratedBy: { id: found.ratedById, name: found.ratedByName },
  };
}
