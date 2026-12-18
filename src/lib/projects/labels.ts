/**
 * @file A project's labels (decision 0088): the names whoever edits a project
 * gives it to sort and find its tasks by, as the staff's tags sort requests
 * (decision 0073), but kept per project and read by everyone who reads it.
 * Which labels a project has is data (`project_label`), never a list in
 * code; this file holds what a label's values may be, which are a tag's:
 * the same tones, and a key made from its name the same way that never
 * changes once the label is added. Free of zod and server code, so the
 * database schema, the services and client components can all import it.
 */
import {
  DEFAULT_TAG_TONE,
  isTagKey,
  isTagTone,
  parseTagFilter,
  TAG_KEY_MAX_LENGTH,
  TAG_KEY_PATTERN,
  TAG_TONES,
  type TagTone,
  tagFilterParam,
  tagKeyFromName,
} from '../requests';

/**
 * The tones a label is shown in: a tag's (`TAG_TONES`), each a pair of theme
 * tokens, so a label never borrows a status's colour. A label always shows
 * its name too, so its tone never carries meaning by itself.
 */
export const LABEL_TONES = TAG_TONES;

/** One label tone. */
export type LabelTone = TagTone;

/** The tone a label gets when nobody chooses one. */
export const DEFAULT_LABEL_TONE: LabelTone = DEFAULT_TAG_TONE;

/**
 * Whether a value is a label tone.
 *
 * @param value - The value to check.
 * @returns Whether it's one of {@link LABEL_TONES}.
 */
export function isLabelTone(value: unknown): value is LabelTone {
  return isTagTone(value);
}

/** The most characters a label's key has: a tag key's. */
export const LABEL_KEY_MAX_LENGTH = TAG_KEY_MAX_LENGTH;

/**
 * The form of a label's key: a tag's, lower-case letters, digits and
 * underscores, at most 40 characters. A key never changes once its label is
 * added, and is unique in its project: addresses that filter a project's
 * tasks by a label hold it.
 */
export const LABEL_KEY_PATTERN = TAG_KEY_PATTERN;

/**
 * Whether a value has the form of a label's key. It says nothing about
 * whether the project has a label with that key; the services look that up.
 *
 * @param value - The value to check.
 * @returns Whether it's a well-formed key.
 */
export function isLabelKey(value: unknown): value is string {
  return isTagKey(value);
}

/**
 * The key a new label gets from its name, as a tag's: "Design" becomes
 * `design`, then `design_2` when the project has that key already, and a
 * name without a letter or digit to use becomes `tag`.
 *
 * @param name - The label's name.
 * @param taken - Whether a key is taken already in the project (by any of its labels, archived
 *   ones too).
 * @returns A key that isn't taken.
 */
export function labelKeyFromName(name: string, taken: (key: string) => boolean): string {
  return tagKeyFromName(name, taken);
}

/**
 * Reads the `labels` parameter of a project's Tasks table and board
 * (`?labels=design,urgent`): the keys of the labels a task must all have,
 * read as a request list's `tags` are (`parseTagFilter`): the well-formed
 * keys that `known` accepts, once each, sorted, at most `MAX_LABEL_FILTER`.
 *
 * @param value - The parameter, if any.
 * @param known - Whether the project has a label with this key; every well-formed key by default.
 * @returns The keys; empty when nothing is filtered by.
 */
export function parseLabelFilter(
  value: string | undefined,
  known?: (key: string) => boolean,
): string[] {
  return parseTagFilter(value, known);
}

/**
 * Writes the keys of the labels a list is filtered by as its `labels`
 * parameter, as {@link parseLabelFilter} reads it.
 *
 * @param keys - The keys.
 * @returns The parameter's value, or `undefined` when there are none (no parameter).
 */
export function labelFilterParam(keys: readonly string[]): string | undefined {
  return tagFilterParam(keys);
}
