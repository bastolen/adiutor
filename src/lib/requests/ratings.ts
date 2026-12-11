/**
 * @file Ratings (decision 0078): someone at the company rates a request
 * that's done from one to five stars, with a comment if they like. A
 * request has one rating, which they may change while it's done. Free of
 * zod and server code, so the schema, the services and client components
 * can all import it.
 */

/** The stars a rating can give, from the lowest to the highest. */
export const RATING_STARS = [1, 2, 3, 4, 5] as const;

/** A rating's stars. */
export type RatingStars = (typeof RATING_STARS)[number];

/** The most stars a rating gives. */
export const MOST_STARS = 5;

/**
 * Whether a value is a rating's stars: a whole number from one to five.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link RATING_STARS}.
 */
export function isRatingStars(value: unknown): value is RatingStars {
  return (RATING_STARS as readonly unknown[]).includes(value);
}

/**
 * Reads stars from text, such as a `rating` entry's value or the `rate`
 * parameter of a request's address.
 *
 * @param value - The text.
 * @returns The stars, or `null` when the text isn't one of {@link RATING_STARS}.
 */
export function parseRatingStars(value: string | null | undefined): RatingStars | null {
  if (value === null || value === undefined || !/^[1-5]$/.test(value)) {
    return null;
  }
  const stars = Number(value);
  return isRatingStars(stars) ? stars : null;
}
