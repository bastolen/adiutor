/**
 * @file The start of a project's description as plain text, for its
 * Settings row (decision 0083: a row shows what a setting holds now). The
 * Markdown is read as the page reads it (`wordsOfMarkdown`), so no
 * formatting marks, addresses or images come along; the row shows two lines
 * of it at most.
 */
import wordsOfMarkdown from '@/components/ui/markdown/words';
import type { RequestTextFormat } from '@/lib/requests';

/** The most characters of the description the row is given: more than its two lines hold. */
export const PREVIEW_LENGTH = 200;

/**
 * The start of a description as plain text on one line, cut at a word and
 * ended with "…" when it's longer than {@link PREVIEW_LENGTH}.
 *
 * @param description - The description.
 * @param format - Its format: a Markdown text is read for its words, a plain one taken as it is.
 * @returns Its start as plain text; `''` for an empty one.
 */
export default function descriptionPreview(description: string, format: RequestTextFormat): string {
  const words = (format === 'markdown' ? wordsOfMarkdown(description) : description)
    .replace(/\s+/g, ' ')
    .trim();
  if (words.length <= PREVIEW_LENGTH) {
    return words;
  }
  const cut = words.slice(0, PREVIEW_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > PREVIEW_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
