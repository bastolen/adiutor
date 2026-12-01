/**
 * @file Character references as the editor reads them: as the server's
 * Markdown reader (micromark) does, every HTML named reference and numbers by
 * micromark's rule, in a text's words and in a link's address alike. Tiptap
 * reads only `&lt;`, `&gt;`, `&quot;`, `&amp;` and numbers by HTML's rule
 * (`&#128;` is `€` there, `�` on the server), and writes a `&` back as
 * `&amp;`, so a reference it didn't read became text with the first save.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import { decodeNamedCharacterReference } from 'decode-named-character-reference';

import { referencedCharacter } from '@/lib/requests';

/**
 * A character reference, as micromark finds one: a number (in decimal or
 * hexadecimal, `&#64;`, `&#x40;`) or a name of letters and digits (`&amp;`).
 */
const CHARACTER_REFERENCE = /&(#(?:\d{1,7}|x[\da-f]{1,6})|[\da-z]{1,31});/gi;

/** A character reference at the start of a text, as micromark finds one. */
const REFERENCE_AT_START = /^&(#(?:\d{1,7}|x[\da-f]{1,6})|[\da-z]{1,31});/i;

/**
 * The character one reference stands for, or the reference as it was
 * written when it stands for none.
 *
 * @param written - The whole reference, `&` to `;`.
 * @param body - What's between them.
 * @returns The character (a named one may be two), or the reference as written.
 */
function referenced(written: string, body: string): string {
  if (!body.startsWith('#')) {
    return decodeNamedCharacterReference(body) || written;
  }
  const hexadecimal = body.charAt(1) === 'x' || body.charAt(1) === 'X';
  return referencedCharacter(
    Number.parseInt(body.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10),
  );
}

/**
 * A text with its character references read as the server reads them
 * (micromark's rule, numbers and names alike). For a link's address whose
 * backslash escapes marked has read already: that of a link defined below
 * the text.
 *
 * @param text - The text as marked gives it.
 * @returns The text as the server reads it.
 */
export function withReferencesRead(text: string): string {
  return text.replace(CHARACTER_REFERENCE, referenced);
}

/**
 * The character reference a text starts with, as micromark reads it.
 *
 * @param src - The text.
 * @returns The reference as written and the character(s) it stands for, or
 *   `null` when the text starts with none (`&` alone, or a name HTML doesn't have).
 */
export function referenceAt(src: string): { written: string; character: string } | null {
  const match = REFERENCE_AT_START.exec(src);
  if (match === null) {
    return null;
  }
  const [written, body = ''] = match;
  const character = referenced(written, body);
  return character === written ? null : { written, character };
}

/**
 * Characters written as numeric references in hexadecimal, one per code
 * point: the form in which Tiptap's own reading of a text's words, which
 * runs once over them, gives exactly these characters, and never reads them
 * together with what's before them.
 *
 * @param characters - The characters.
 * @returns The references.
 */
export function asNumericReferences(characters: string): string {
  return [...characters]
    .map((character) => `&#x${(character.codePointAt(0) ?? 0).toString(16)};`)
    .join('');
}
