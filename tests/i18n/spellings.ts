/**
 * @file Every way to write a name in upper and lower case, for the tests that
 * check a time zone counts in one spelling only.
 */

/**
 * Writes a name in every mix of upper and lower case, its own included.
 *
 * @param name - The name; a short one, as each letter doubles the number.
 * @returns The spellings, each once.
 */
export function spellingsOf(name: string): string[] {
  return [...name].reduce<string[]>(
    (written, character) =>
      [...new Set([character.toLowerCase(), character.toUpperCase()])].flatMap((letter) =>
        written.map((start) => start + letter),
      ),
    [''],
  );
}
