/**
 * @file Tags: the labels the staff put on requests to sort and find them by,
 * which only the staff see (decision 0073). Which tags there are is data
 * (`tag`), never a list in code; this file holds what a tag's values may
 * be. Free of zod and server code, so the schema, the services and client
 * components can all import it.
 */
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

/**
 * The form of a tag's key: lower-case letters, digits and underscores, at
 * most 40 characters, like a request type's. A key never changes once its
 * tag is added: the list's filter and webhooks hold it.
 */
export const TAG_KEY_PATTERN = /^[a-z0-9_]{1,40}$/;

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
