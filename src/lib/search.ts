/**
 * @file The search of what's written (decision 0080) as people see it: the
 * words a search looks for, the plain text of a stored Markdown text, and
 * the short excerpt a list shows of where a search found something, with the
 * words found marked. Everything is built as text, never as HTML: the page
 * renders the parts. The database side is in `src/db/search.ts` (the
 * indexes' expression), `src/server/search.ts` (the query) and each topic's
 * conditions (`src/server/requests/search.ts`); they fold accents and match
 * words from their start, as {@link foldForSearch} and {@link excerptAround}
 * do. It's shared by every topic that searches what's written.
 */

/** The most characters of a search that are looked for in what's written; the rest is ignored. */
export const SEARCH_TEXT_MAX_LENGTH = 200;

/** The fewest characters a word needs to be looked for in what's written. */
export const MIN_SEARCH_WORD_LENGTH = 2;

/**
 * The fewest characters a word needs to match the start of longer words;
 * a shorter one matches only a whole word ("ok" finds "ok", not "okay"),
 * so a short search stays cheap and precise.
 */
export const MIN_PREFIX_LENGTH = 3;

/** The most words of one search that are looked for in what's written; the rest are ignored. */
export const MAX_SEARCH_WORDS = 8;

/** The characters an excerpt of a list shows, at most, around the first word found. */
export const LIST_EXCERPT_LENGTH = 140;

/** The characters an excerpt on a board card shows, at most. */
export const CARD_EXCERPT_LENGTH = 80;

/** A run of letters and digits: one word. */
const WORD = /[\p{L}\p{N}]+/gu;

/** A letter or a digit. */
const WORD_CHARACTER = /[\p{L}\p{N}]/u;

/** The combining marks NFD splits an accent into, as the database removes them. */
const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Folds a text as the search compares it: accents removed (NFD, then the
 * combining marks dropped, as the database does) and lowercase.
 *
 * @param text - The text.
 * @returns The folded text.
 */
export function foldForSearch(text: string): string {
  return text.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase();
}

/**
 * The words a search looks for in what's written: its runs of letters and
 * digits, folded, at least {@link MIN_SEARCH_WORD_LENGTH} long, each once, and
 * at most {@link MAX_SEARCH_WORDS} of them from its first
 * {@link SEARCH_TEXT_MAX_LENGTH} characters.
 *
 * @param term - The search, as typed.
 * @returns The words; none when nothing in it is long enough to look for.
 */
export function searchWords(term: string): string[] {
  const words = foldForSearch(term.slice(0, SEARCH_TEXT_MAX_LENGTH)).match(WORD) ?? [];
  return [...new Set(words.filter((word) => word.length >= MIN_SEARCH_WORD_LENGTH))].slice(
    0,
    MAX_SEARCH_WORDS,
  );
}

/** A stored mention's marker (`storedMentionMarker`): an "@" in the excerpt. */
const MENTION_MARKER = /\[@\]\(mention:[0-9a-f-]+\)/g;

/**
 * A link or an image: its text and its address stay, the address in brackets
 * (the search looks in it too). No bracket inside either part, so it runs in
 * linear time on any text.
 */
const LINK = /!?\[([^[\]\n]*)\]\(([^()\n]*)\)/g;

/** Markdown's marks that aren't words: emphasis, code, headings, quotes, list markers, tables. */
const MARKS = /[*_~`#>|]+|^[ \t]*(?:[-+]|\d+[.)])[ \t]+/gm;

/** Runs of white space, which an excerpt shows as one space. */
const SPACE = /\s+/g;

/**
 * The plain text of a stored Markdown text, for an excerpt: a mention
 * becomes an "@" (an excerpt names nobody), a link its text with its
 * address in brackets, and Markdown's marks and line breaks go. Every
 * pattern runs in linear time, as stored texts are up to 10,000 characters. It's for reading a few words, not for showing
 * the text: that's `RequestText`.
 *
 * @param markdown - The stored text.
 * @returns The text on one line.
 */
export function plainTextOf(markdown: string): string {
  return markdown
    .replace(MENTION_MARKER, '@')
    .replace(LINK, (_link, label: string, address: string) =>
      address ? `${label} (${address})` : label,
    )
    .replace(MARKS, ' ')
    .replace(SPACE, ' ')
    .trim();
}

/** A piece of an excerpt: text, and whether it's a word the search found. */
export interface ExcerptPart {
  /** The text. */
  text: string;
  /** Whether it's (the start of) a word the search looked for. */
  match: boolean;
}

/**
 * Folds a text one character at a time, keeping where each folded
 * character came from, so a match in the folded text can be marked in the
 * text as it was written.
 *
 * @param text - The text.
 * @returns The folded text and, per folded UTF-16 unit, its index in `text`.
 */
function foldWithIndexes(text: string): { folded: string; from: number[] } {
  let folded = '';
  const from: number[] = [];
  let index = 0;
  for (const character of text) {
    const part = foldForSearch(character);
    folded += part;
    for (let unit = 0; unit < part.length; unit += 1) {
      from.push(index);
    }
    index += character.length;
  }
  return { folded, from };
}

/**
 * Finds where the words a search looked for start a word in a text: each
 * match from the start of a word (as the database matches; a word shorter
 * than {@link MIN_PREFIX_LENGTH} only as a whole word), the longest word
 * first where two start at the same place, never two overlapping.
 *
 * @param text - The text.
 * @param words - The folded words ({@link searchWords}).
 * @returns The matches as `[start, end)` in `text`, in order.
 */
function matchesIn(text: string, words: readonly string[]): [number, number][] {
  const { folded, from } = foldWithIndexes(text);
  const byLength = [...words].sort((a, b) => b.length - a.length);
  const matches: [number, number][] = [];
  let at = 0;
  while (at < folded.length) {
    const position = at;
    const startsWord = position === 0 || !WORD_CHARACTER.test(folded.charAt(position - 1));
    const word = startsWord
      ? byLength.find(
          (candidate) =>
            folded.startsWith(candidate, position) &&
            (candidate.length >= MIN_PREFIX_LENGTH ||
              !WORD_CHARACTER.test(folded.charAt(position + candidate.length))),
        )
      : undefined;
    if (word) {
      const end = at + word.length;
      matches.push([from[at] ?? text.length, from[end] ?? text.length]);
      at = end;
    } else {
      at += 1;
    }
  }
  return matches;
}

/**
 * Moves an index of a text back to the start of the character it falls in,
 * so a cut never splits a surrogate pair.
 *
 * @param text - The text.
 * @param index - The index.
 * @returns The index, or the one before it at a low surrogate.
 */
function atCharacter(text: string, index: number): number {
  const unit = text.charCodeAt(index);
  return unit >= 0xdc00 && unit <= 0xdfff && index > 0 ? index - 1 : index;
}

/**
 * The excerpt of a text around the first word a search found in it: at most
 * `maxLength` characters, starting a little before the match (at a space
 * where there is one), with "…" where text was cut off, and the words found
 * marked. A text the words aren't in gives its start.
 *
 * @param text - The plain text ({@link plainTextOf}).
 * @param words - The folded words ({@link searchWords}).
 * @param maxLength - The most characters to show, without the "…".
 * @returns The excerpt's parts, in order; none for an empty text.
 */
export function excerptAround(
  text: string,
  words: readonly string[],
  maxLength: number,
): ExcerptPart[] {
  if (text === '') {
    return [];
  }
  const matches = matchesIn(text, words);
  const first = matches[0]?.[0] ?? 0;
  let start = 0;
  if (text.length > maxLength && first > maxLength / 4) {
    // Some words of context before the match, from the start of a word.
    const lead = Math.max(0, first - Math.floor(maxLength / 4));
    const space = text.indexOf(' ', lead);
    start = atCharacter(text, space !== -1 && space < first ? space + 1 : lead);
  }
  const end = atCharacter(text, Math.min(text.length, start + maxLength));
  const parts: ExcerptPart[] = [];
  /**
   * Adds a piece of the excerpt, if it has any text.
   *
   * @param from - Where it starts in `text`.
   * @param to - Where it ends.
   * @param match - Whether it's a word found.
   */
  const add = (from: number, to: number, match: boolean) => {
    if (to > from) {
      parts.push({ text: text.slice(from, to), match });
    }
  };
  let at = start;
  matches
    .filter(([matchStart]) => matchStart >= start && matchStart < end)
    .forEach(([matchStart, matchEnd]) => {
      add(at, matchStart, false);
      add(matchStart, Math.min(matchEnd, end), true);
      at = Math.min(matchEnd, end);
    });
  add(at, end, false);
  if (start > 0) {
    parts.unshift({ text: '…', match: false });
  }
  if (end < text.length) {
    parts.push({ text: '…', match: false });
  }
  return parts;
}
