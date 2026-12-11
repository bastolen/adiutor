/**
 * @file The link in an email about a request that signs its recipient in
 * (decision 0036). The email links straight to Better Auth's endpoint
 * ({@link REQUEST_LINK_URL_PATH}), which signs a person's click in and opens
 * the request; anything else (a mail scanner, a browser that doesn't say a
 * person clicked, someone else signed in in that browser, a link that no
 * longer works) goes to the confirmation page ({@link REQUEST_LINK_PAGE})
 * first, whose Continue posts the link to the same endpoint (a POST, which no
 * link can make); with nobody signed in in that browser, the page sends it
 * by itself (decision 0038). The link may be used again and again while it
 * lasts. It may name the entry the email points at (`entry`), which it
 * passes on to the request's page (`?entry=<ID>`), so the reader's activity
 * filter never hides it, and the stars an email's rating link was clicked
 * at (`rate`), which open the request's rating dialog with them chosen.
 */
import { ENTRY_PARAM, isEntryId, parseRatingStars, RATE_PARAM } from '@/lib/requests';

/**
 * How long a request link works, in days: what the email says, and when the
 * job that sends it lets it expire (`createRequestLink`).
 */
export const REQUEST_LINK_DAYS = 14;

/** Better Auth's endpoint that signs in with a request link, as its plugin registers it. */
export const REQUEST_LINK_ENDPOINT = '/request-link/sign-in';

/** The address of {@link REQUEST_LINK_ENDPOINT}, under the app's `/api/auth` handler. */
export const REQUEST_LINK_URL_PATH = `/api/auth${REQUEST_LINK_ENDPOINT}`;

/** The confirmation page a request link goes to when it doesn't sign in straight away. */
export const REQUEST_LINK_PAGE = '/auth/request-link';

/**
 * The query parameter on the confirmation page's address when its own
 * Continue came back to it: the browser didn't show that the page sent it
 * (no `Sec-Fetch-Site`, as in browsers before 2023), or the sign-in failed.
 * The page then waits for a click instead of continuing by itself again, so
 * it never goes round in a loop (decision 0038).
 */
export const REQUEST_LINK_RETRY_PARAM = 'retry';

/**
 * The query of a request link's addresses: its token, the entry it points
 * at when that's an entry's ID, and the stars clicked when they're 1 to 5
 * (anything else is left out).
 *
 * @param token - The link's token.
 * @param entry - The entry's ID, if any.
 * @param rate - The stars clicked, if any.
 * @returns The query.
 */
function linkQuery(
  token: string,
  entry: string | null | undefined,
  rate: string | null | undefined,
): URLSearchParams {
  const query = new URLSearchParams({ token });
  if (isEntryId(entry)) {
    query.set(ENTRY_PARAM, entry);
  }
  const stars = parseRatingStars(rate);
  if (stars !== null) {
    query.set(RATE_PARAM, String(stars));
  }
  return query;
}

/**
 * Builds the address a request link signs in at.
 *
 * @param token - The link's token.
 * @param options - Options.
 * @param options.entry - The ID of the entry the link points at, passed on to the request.
 * @param options.rate - The stars a rating link stands for, passed on to the request.
 * @returns The path and query, e.g. `/api/auth/request-link/sign-in?token=…&entry=…`.
 */
export function requestLinkPath(
  token: string,
  { entry = null, rate = null }: { entry?: string | null; rate?: string | null } = {},
): string {
  return `${REQUEST_LINK_URL_PATH}?${linkQuery(token, entry, rate)}`;
}

/**
 * Builds the confirmation page's address for a request link.
 *
 * @param token - The link's token.
 * @param options - Options.
 * @param options.entry - The ID of the entry the link points at, passed on to the request.
 * @param options.rate - The stars a rating link stands for, passed on to the request.
 * @param options.retry - Whether the page's own Continue came back to it
 *   ({@link REQUEST_LINK_RETRY_PARAM}), so it waits for a click.
 * @returns The path and query, e.g. `/auth/request-link?token=…&entry=…`.
 */
export function requestLinkPagePath(
  token: string,
  {
    entry = null,
    rate = null,
    retry = false,
  }: { entry?: string | null; rate?: string | null; retry?: boolean } = {},
): string {
  const query = linkQuery(token, entry, rate);
  if (retry) {
    query.set(REQUEST_LINK_RETRY_PARAM, '1');
  }
  return `${REQUEST_LINK_PAGE}?${query}`;
}
