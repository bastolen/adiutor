/**
 * @file Saved replies (decision 0074): the placeholders a saved reply's text
 * may hold, how they're filled in when the reply is put into a text, and the
 * most replies there may be. Free of zod and server code, so the services and
 * the dialogs share it.
 */

/**
 * The placeholders a saved reply may hold, each written `{{key}}` with the
 * same English key in every language: the name of whoever raised the request
 * (for a request raised for someone, that person), the name of whoever puts
 * the reply in, and the request's number with its prefix.
 */
export const PLACEHOLDERS = ['requester', 'me', 'number'] as const;

/** One of the placeholders a saved reply may hold. */
export type Placeholder = (typeof PLACEHOLDERS)[number];

/** The most saved replies of their own one staff member may keep. */
export const MAX_OWN_SAVED_REPLIES = 200;

/** The most shared replies there may be. */
export const MAX_SHARED_SAVED_REPLIES = 500;

/** The most characters of a reply's text its excerpt in a list shows. */
const EXCERPT_LENGTH = 140;

/** Anything written like a placeholder: two braces, a word, two braces. Its group is the word. */
const PLACEHOLDER_PATTERN = /\{\{([A-Za-z_]+)\}\}/g;

/** The ASCII punctuation Markdown may read as syntax; any of it may stand after a backslash. */
const MARKDOWN_PUNCTUATION = /[!-/:-@[-`{-~]/g;

/**
 * The text a placeholder is written as.
 *
 * @param placeholder - The placeholder.
 * @returns It as it's written, e.g. `{{requester}}`.
 */
export function placeholderText(placeholder: Placeholder): string {
  return `{{${placeholder}}}`;
}

/**
 * Whether a word is one of the placeholders.
 *
 * @param word - The word between the braces.
 * @returns Whether it is.
 */
function isPlaceholder(word: string): word is Placeholder {
  return (PLACEHOLDERS as readonly string[]).includes(word);
}

/**
 * Writes a plain text (a name, a number) so Markdown reads it as written:
 * every character that could be syntax gets a backslash before it. A name
 * such as `*Pat*` then shows with its stars, and never as a link or a list.
 * Line breaks become spaces.
 *
 * @param text - The plain text.
 * @returns It as Markdown.
 */
export function markdownLiteral(text: string): string {
  return text.replace(/\s+/g, ' ').replace(MARKDOWN_PUNCTUATION, String.raw`\$&`);
}

/**
 * Fills in a saved reply's placeholders. Each value is plain text, written so
 * Markdown reads it as it is ({@link markdownLiteral}). A placeholder whose
 * value isn't known, and anything else written in braces, stays as it was
 * written, so the writer sees what's still to fill in.
 *
 * @param text - The reply's text, as it was saved.
 * @param values - The plain text of each placeholder that's known.
 * @returns The text to put in.
 */
export function fillPlaceholders(
  text: string,
  values: Readonly<Partial<Record<Placeholder, string>>>,
): string {
  return text.replace(PLACEHOLDER_PATTERN, (written: string, word: string) => {
    const value = isPlaceholder(word) ? values[word] : undefined;
    return value === undefined ? written : markdownLiteral(value);
  });
}

/**
 * The words written like a placeholder that aren't one, each once, so a
 * dialog can say a placeholder looks misspelt.
 *
 * @param text - The reply's text.
 * @returns The unknown words, as written (`{{name}}`), in the order they first appear.
 */
export function unknownPlaceholders(text: string): string[] {
  const words = [...text.matchAll(PLACEHOLDER_PATTERN)]
    .filter((match) => !isPlaceholder(match[1] ?? ''))
    .map((match) => match[0]);
  return [...new Set(words)];
}

/**
 * A short excerpt of a reply's text for a list: its words on one line, cut
 * after a few of them. It's shown as plain text, never as Markdown.
 *
 * @param text - The reply's text.
 * @returns The excerpt, with "…" when it was cut.
 */
export function savedReplyExcerpt(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const characters = [...line];
  if (characters.length <= EXCERPT_LENGTH) {
    return line;
  }
  return `${characters.slice(0, EXCERPT_LENGTH).join('').trimEnd()}…`;
}
