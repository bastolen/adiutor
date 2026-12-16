/**
 * @file A project's key (decision 0088): the capitals its tasks are numbered
 * with, "ABC" in "ABC-12". A key is chosen when the project is created and
 * never changes, so a task's number always points at the same task; no two
 * projects ever have the same one. Free of zod, so the new-project form can
 * suggest a key as its name is typed.
 */

/** The shortest key. */
export const PROJECT_KEY_MIN_LENGTH = 2;

/** The longest key (also the key field's `maxLength`, through `input-rules.ts`). */
export const PROJECT_KEY_MAX_LENGTH = 10;

/** A key: 2 to 10 capitals and digits, starting with a capital ("ABC", "WEB2"). */
export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;

/**
 * A key as it may be typed, in either case ("web2"). Checked before the text
 * is put in capitals, since that can turn other letters into plain ones ("ß"
 * becomes "SS"): what's saved is then what was typed.
 */
export const PROJECT_KEY_INPUT_PATTERN = /^[A-Za-z][A-Za-z0-9]{1,9}$/;

/** How many letters of a one-word name a suggested key takes ("Website" becomes "WEB"). */
const ONE_WORD_KEY_LENGTH = 3;

/**
 * Whether a text is a key as it's stored: already in capitals and trimmed.
 *
 * @param value - The text.
 * @returns Whether it's a key.
 */
export function isProjectKey(value: string): boolean {
  return PROJECT_KEY_PATTERN.test(value);
}

/**
 * Suggests a key for a project's name, for the new-project form to fill in
 * as the name is typed: the first letter of each word ("Website relaunch"
 * becomes "WR"), or the first three letters of a single word ("Website"
 * becomes "WEB"). Accents are dropped ("Één" counts as "EEN"), anything but
 * letters and digits separates words, and whatever comes before the first
 * letter is skipped, since a key starts with one. Whether another project
 * has the key already is for the service to say.
 *
 * @param name - The project's name as typed.
 * @returns The suggested key, or `''` when the name gives none (fewer than two letters or digits).
 */
export function projectKeyFromName(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/^[^A-Z]+/, '');
  const words = plain.split(/[^A-Z0-9]+/).filter((word) => word !== '');
  const firstWord = words[0];
  if (firstWord === undefined) {
    return '';
  }
  const key =
    words.length === 1
      ? firstWord.slice(0, ONE_WORD_KEY_LENGTH)
      : words
          .map((word) => word.charAt(0))
          .join('')
          .slice(0, PROJECT_KEY_MAX_LENGTH);
  return isProjectKey(key) ? key : '';
}
