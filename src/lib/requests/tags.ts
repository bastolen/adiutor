/**
 * @file Tags: the labels the staff put on requests to sort and find them by,
 * which only the staff see (decision 0073). Which tags there are is data
 * (`tag`), never a list in code; this file holds what a tag's values may
 * be. Free of zod and server code, so the schema, the services and client
 * components can all import it.
 */
import { MAX_TAG_FILTER } from '../input-rules';
import { keyFromName } from './values';

/**
 * The tones a tag is shown in, each a pair of theme tokens (`tag-<tone>` on
 * `tag-<tone>-soft`). Kept apart from the status colours (success, warning,
 * danger), so a tag never borrows a status's meaning; a tag always shows
 * its name too, so its tone never carries meaning by itself.
 */
export const TAG_TONES = ['grey', 'blue', 'green', 'yellow', 'red', 'purple'] as const;

/** One tag tone. */
export type TagTone = (typeof TAG_TONES)[number];

/** The tone a tag gets when nobody chooses one. */
export const DEFAULT_TAG_TONE: TagTone = 'grey';

/**
 * Whether a value is a tag tone.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TAG_TONES}.
 */
export function isTagTone(value: unknown): value is TagTone {
  return (TAG_TONES as readonly unknown[]).includes(value);
}

/** The most characters a tag's key has. */
export const TAG_KEY_MAX_LENGTH = 40;

/**
 * The form of a tag's key: lower-case letters, digits and underscores, at
 * most {@link TAG_KEY_MAX_LENGTH} characters, like a request type's. A key
 * never changes once its tag is added: the list's filter and webhooks hold it.
 */
export const TAG_KEY_PATTERN = new RegExp(`^[a-z0-9_]{1,${TAG_KEY_MAX_LENGTH}}$`);

/**
 * Whether a value has the form of a tag's key. It says nothing about
 * whether a tag with that key exists; the services look that up.
 *
 * @param value - The value to check.
 * @returns Whether it's a well-formed key.
 */
export function isTagKey(value: unknown): value is string {
  return typeof value === 'string' && TAG_KEY_PATTERN.test(value);
}

/**
 * The key a new tag gets from its name: "Billing" becomes `billing`, then
 * `billing_2`, and a name without a letter or digit to use becomes `tag`.
 *
 * @param name - The tag's name.
 * @param taken - Whether a key is taken already (by any tag, archived ones too).
 * @returns A key that isn't taken.
 */
export function tagKeyFromName(name: string, taken: (key: string) => boolean): string {
  return keyFromName(name, taken, 'tag');
}

/** What separates the tags' keys in the `tags` parameter of a list of requests. */
export const TAG_FILTER_SEPARATOR = ',';

/**
 * The longest `tags` parameter read: {@link MAX_TAG_FILTER} keys of the
 * longest kind, each with its separator. Anything after it is ignored, so a
 * long address costs no more work than a full filter.
 */
export const TAG_FILTER_MAX_LENGTH = MAX_TAG_FILTER * (TAG_KEY_MAX_LENGTH + 1);

/**
 * Reads the `tags` parameter of a list of requests (`?tags=billing,urgent`):
 * the keys of the tags a request must all have. Keeps the well-formed keys
 * that `known` accepts (the tags there are, so an unknown key is dropped),
 * once each, sorted, and at most {@link MAX_TAG_FILTER} of them, so one
 * choice always has one address. Only the first
 * {@link TAG_FILTER_MAX_LENGTH} characters are read, without the key they
 * cut through.
 *
 * @param value - The parameter, if any.
 * @param known - Whether a key is a tag's; every well-formed key by default.
 * @returns The keys; empty when nothing is filtered by.
 */
export function parseTagFilter(
  value: string | undefined,
  known: (key: string) => boolean = () => true,
): string[] {
  if (!value) {
    return [];
  }
  const pieces = value.slice(0, TAG_FILTER_MAX_LENGTH).split(TAG_FILTER_SEPARATOR);
  if (value.length > TAG_FILTER_MAX_LENGTH) {
    // The last piece may be part of a longer key.
    pieces.pop();
  }
  const keys = new Set(pieces.filter((key) => isTagKey(key) && known(key)));
  return [...keys].sort().slice(0, MAX_TAG_FILTER);
}

/**
 * Writes the keys of the tags a list is filtered by as its `tags`
 * parameter, as {@link parseTagFilter} reads it: sorted, once each.
 *
 * @param keys - The keys.
 * @returns The parameter's value, or `undefined` when there are none (no parameter).
 */
export function tagFilterParam(keys: readonly string[]): string | undefined {
  return keys.length === 0 ? undefined : [...new Set(keys)].sort().join(TAG_FILTER_SEPARATOR);
}

/**
 * What a `tags` entry records about the tag it's about: that it was put on
 * the request, or taken off. Stored as the entry's new value.
 */
export const TAG_CHANGES = ['added', 'removed'] as const;

/** One change of a request's tags. */
export type TagChange = (typeof TAG_CHANGES)[number];

/**
 * Whether a value is a change of a request's tags.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link TAG_CHANGES}.
 */
export function isTagChange(value: unknown): value is TagChange {
  return (TAG_CHANGES as readonly unknown[]).includes(value);
}
