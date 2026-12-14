/**
 * @file The anchors of a request's page that a link can point at: each entry
 * of its activity (`#entry-<entry ID>`) and its description. The emails about
 * a request link to the news they tell of with them, so the page opens there.
 * Both are section IDs (`isSectionId` in `src/lib/redirect.ts`), so signing
 * in on the way keeps them. A link to an entry also names it in its query
 * (`?entry=<entry ID>`): the anchor never reaches the server and the query
 * does, so the page can show that entry whatever the reader's activity filter.
 * A link from the email that asks for a rating names the stars clicked
 * (`?rate=<stars>`), so the page opens the rating dialog with them chosen.
 */
import { UUID_SOURCE } from '../uuid';
import { requestPath } from './number';
import { parseRatingStars } from './ratings';

/** The anchor of a request's description, the card at the top of its page. */
export const DESCRIPTION_ANCHOR = 'request-description';

/** The anchor of a request's rating in its Details (decision 0079), where an email asks for one. */
export const RATING_ANCHOR = 'request-rating';

/** The query parameter that names the entry an address points at: `?entry=<entry ID>`. */
export const ENTRY_PARAM = 'entry';

/**
 * The query parameter that names the stars clicked in the email that asks
 * for a rating (decision 0079): `?rate=<1 to 5>`. The page opens its rating
 * dialog with them chosen; nothing is saved until the reader sends it.
 */
export const RATE_PARAM = 'rate';

/** What every entry's anchor starts with. */
const ENTRY_ANCHOR_PREFIX = 'entry-';

/** An entry's ID as its anchor holds it: a UUID, in lowercase. */
const ENTRY_ID = new RegExp(`^${UUID_SOURCE}$`);

/**
 * The anchor of an entry of a request's activity.
 *
 * @param entryId - The entry's ID.
 * @returns The anchor, e.g. `entry-019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b`.
 */
export function entryAnchor(entryId: string): string {
  return `${ENTRY_ANCHOR_PREFIX}${entryId}`;
}

/**
 * Checks whether an anchor names an entry of a request's activity.
 *
 * @param anchor - The anchor, without its `#`, or `null`.
 * @returns Whether it's `entry-` followed by an entry's ID.
 */
export function isEntryAnchor(anchor: string | null): anchor is string {
  return (
    anchor !== null &&
    anchor.startsWith(ENTRY_ANCHOR_PREFIX) &&
    ENTRY_ID.test(anchor.slice(ENTRY_ANCHOR_PREFIX.length))
  );
}

/**
 * Checks whether a value is an entry's ID (a UUID, in lowercase), as an
 * address may name it (`?entry=<ID>`).
 *
 * @param value - The value, e.g. a query parameter.
 * @returns Whether it is one.
 */
export function isEntryId(value: unknown): value is string {
  return typeof value === 'string' && ENTRY_ID.test(value);
}

/**
 * The ID of the entry an anchor names.
 *
 * @param anchor - The anchor, or `null`.
 * @returns The entry's ID, or `null` for any other anchor.
 */
export function entryIdOf(anchor: string | null): string | null {
  return isEntryAnchor(anchor) ? anchor.slice(ENTRY_ANCHOR_PREFIX.length) : null;
}

/**
 * The address of a request's page, naming the entry a link points at in its
 * query (`?entry=<ID>`), so the page shows it whatever the reader's activity
 * filter, and the stars an email's rating link was clicked at (`?rate=<1 to
 * 5>`). Anything that isn't an entry's ID or stars is left out.
 *
 * @param reference - The request's number with the current prefix, e.g. "AD-142".
 * @param entryId - The entry's ID, or `null` for none.
 * @param rate - The stars clicked, or `null` for none.
 * @returns The path, e.g. `/requests/AD-142?entry=<ID>`.
 */
export function requestPathWithEntry(
  reference: string,
  entryId: string | null | undefined,
  rate: string | null | undefined = null,
): string {
  const query = new URLSearchParams();
  if (isEntryId(entryId)) {
    query.set(ENTRY_PARAM, entryId);
  }
  const stars = parseRatingStars(rate);
  if (stars !== null) {
    query.set(RATE_PARAM, String(stars));
  }
  const search = query.toString();
  return search ? `${requestPath(reference)}?${search}` : requestPath(reference);
}

/**
 * The address of a request's page opened at an anchor: an entry is named in
 * the query too (`?entry=<ID>#entry-<ID>`), the description by its anchor only.
 *
 * @param reference - The request's number with the current prefix, e.g. "AD-142".
 * @param anchor - The anchor (`entryAnchor`, `DESCRIPTION_ANCHOR`), or `null` for the top.
 * @returns The path, e.g. `/requests/AD-142?entry=<ID>#entry-<ID>`.
 */
export function requestPathAt(reference: string, anchor: string | null): string {
  const path = requestPathWithEntry(reference, entryIdOf(anchor));
  return anchor === null ? path : `${path}#${anchor}`;
}
