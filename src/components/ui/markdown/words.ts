/**
 * @file The words of a Markdown text without its formatting, for where a
 * text is shown as plain text: the start of a text in a chat message of a
 * webhook (`src/server/webhooks/formats.ts`) and a project's description in
 * its Settings row. It reads the text as the page does (`markdownReader`),
 * so what's a word and what's formatting is the same everywhere.
 */
import type { Nodes, Root } from 'mdast';

import { emphasisRuns, MAX_EMPHASIS_RUNS, MAX_NESTING, markdownReader, nestingDepth } from './tree';

/** The kinds of node that end a block of text, so the next one starts after a space. */
const BLOCKS: ReadonlySet<string> = new Set([
  'blockquote',
  'code',
  'heading',
  'list',
  'listItem',
  'paragraph',
  'table',
  'tableCell',
  'tableRow',
  'thematicBreak',
]);

/**
 * The words of a Markdown text, without its formatting: its text, its code
 * and its images' descriptions, never an address. A text too costly to read
 * (as on the page: too many emphasis marks, or nested too deeply) is taken
 * as it was written.
 *
 * @param text - The text.
 * @returns Its words, with blocks apart.
 */
export default function wordsOfMarkdown(text: string): string {
  if (emphasisRuns(text) > MAX_EMPHASIS_RUNS) {
    return text;
  }
  let tree: Root;
  try {
    tree = markdownReader().parse(text);
  } catch (error) {
    // Nested so deeply that the reader's own walk overflowed the stack: the page shows it as written.
    if (error instanceof RangeError) {
      return text;
    }
    throw error;
  }
  if (nestingDepth(tree) > MAX_NESTING) {
    return text;
  }
  const parts: string[] = [];
  // Walked with a list rather than by calling itself: a text can be nested deeply.
  const waiting: Nodes[] = [tree];
  for (let node = waiting.pop(); node; node = waiting.pop()) {
    if (BLOCKS.has(node.type) || node.type === 'break') {
      parts.push(' ');
    }
    if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'code') {
      parts.push(node.value);
    } else if (node.type === 'image' || node.type === 'imageReference') {
      parts.push(node.alt ?? '');
    } else if ('children' in node) {
      waiting.push(...[...node.children].reverse());
    }
  }
  return parts.join('');
}
