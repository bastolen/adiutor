/**
 * @file Blank space written so readers see what the editor shows. Markdown
 * collapses blank lines: an empty paragraph (Enter pressed twice) or one of
 * only line breaks or spaces showed nothing once saved, where the editor
 * showed an empty line, or several. So such a paragraph is written as lines
 * holding a no-break space (`&nbsp;`, one per line it shows, joined by line
 * breaks), which the server shows as blank lines, and it's read back as the
 * paragraph it was: empty, or only its line breaks. Blank lines a text holds
 * between its blocks, also in quotes and list items, which readers never
 * see, are no paragraph in the editor either. Blank paragraphs at the start
 * and the end of a text are left out, like the spaces around it.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

/** What each line of a blank paragraph is written as: a no-break space, which no reader collapses. */
export const BLANK_LINE = '&nbsp;';

/** A text that shows nothing: only spaces, tabs and no-break spaces. */
const SHOWS_NOTHING = /^[ \t\u00a0]*$/;

/**
 * Whether a text shows nothing: only spaces, tabs and no-break spaces, in
 * any formatting but code, whose spaces show in its box.
 *
 * @param node - The text, as the editor's JSON.
 * @returns Whether it shows nothing.
 */
function isBlankText(node: JSONContent): boolean {
  return (
    node.type === 'text' &&
    SHOWS_NOTHING.test(node.text ?? '') &&
    !(node.marks ?? []).some((mark) => mark.type === 'code')
  );
}

/**
 * Whether a paragraph's words show nothing: no words, or only line breaks
 * and texts that show nothing ({@link isBlankText}).
 *
 * @param content - The paragraph's words, mentions, images and line breaks, as the editor's JSON.
 * @returns Whether they show nothing.
 */
export function isBlank(content: readonly JSONContent[] | undefined): boolean {
  return (content ?? []).every((node) => node.type === 'hardBreak' || isBlankText(node));
}

/**
 * How many line breaks a paragraph's words hold.
 *
 * @param content - The paragraph's words and line breaks, as the editor's JSON.
 * @returns How many.
 */
function lineBreaksIn(content: readonly JSONContent[] | undefined): number {
  return (content ?? []).filter((node) => node.type === 'hardBreak').length;
}

/**
 * Whether a paragraph shows a single blank line: it shows nothing
 * ({@link isBlank}) and holds no line break.
 *
 * @param block - The block.
 * @returns Whether it does.
 */
export function isOneBlankLine(block: JSONContent | undefined): boolean {
  return block?.type === 'paragraph' && isBlank(block.content) && lineBreaksIn(block.content) === 0;
}

/**
 * A blank paragraph ({@link isBlank}) as Markdown: a no-break space for each
 * line it shows, joined by line breaks (`&nbsp;  \n&nbsp;`), so the server
 * shows as many blank lines.
 *
 * @param content - The paragraph's line breaks and spaces, as the editor's JSON.
 * @returns The paragraph as Markdown.
 */
export function blankLines(content: readonly JSONContent[] | undefined): string {
  return Array.from({ length: lineBreaksIn(content) + 1 }, () => BLANK_LINE).join('  \n');
}

/**
 * Notes a reader takes on a paragraph: that the text wrote it, so it stays
 * when it's empty ({@link withUnwrittenBlanksLeftOut}).
 */
export interface BlankNote {
  /** Whether the paragraph was written in the text (`&nbsp;`), where it could be blank. */
  writtenBlank?: true;
}

/**
 * A paragraph as read, as the paragraph it was written for when it shows
 * nothing ({@link isBlank}): only its line breaks, so lines of a no-break
 * space ({@link blankLines}) read back as empty lines, and a paragraph of
 * one as an empty paragraph, as Tiptap reads it. It's noted as written
 * ({@link BlankNote}).
 *
 * @param paragraph - The paragraph as read.
 * @returns The same, its blank lines empty.
 */
export function withBlankLinesRead(paragraph: JSONContent): JSONContent & BlankNote {
  if (paragraph.type !== 'paragraph' || !isBlank(paragraph.content)) {
    return paragraph;
  }
  const lineBreaks = (paragraph.content ?? []).filter((node) => node.type === 'hardBreak');
  return { ...paragraph, content: lineBreaks, writtenBlank: true };
}

/**
 * The blocks whose children Tiptap's reader makes empty paragraphs among,
 * of blank lines (`parseBlockChildren`): the document, a quote, a list's
 * item and a task. A table's cell holds the one paragraph it's read as.
 */
const BLOCK_HOLDERS: ReadonlySet<string> = new Set(['doc', 'blockquote', 'listItem', 'taskItem']);

/**
 * Whether a block is an empty paragraph that the text didn't write: one
 * Tiptap's reader made of blank lines ({@link BlankNote}).
 *
 * @param block - The block.
 * @returns Whether it is.
 */
function isUnwrittenBlank(block: JSONContent & BlankNote): boolean {
  return (
    block.type === 'paragraph' && (block.content ?? []).length === 0 && block.writtenBlank !== true
  );
}

/**
 * A node as read, without the empty paragraphs Tiptap's reader made of
 * blank lines among its blocks and those inside them ({@link isUnwrittenBlank}),
 * except an item's first, which holds its words. A quote left without a
 * block (`>` and nothing more) is left out too: the server shows nothing of
 * it. The notes are taken off.
 *
 * @param node - The node.
 * @returns The same, without them, or nothing for a quote of nothing.
 */
function withoutUnwrittenBlanks(node: JSONContent & BlankNote): JSONContent | null {
  const rest: JSONContent & BlankNote = { ...node };
  delete rest.writtenBlank;
  const holds = BLOCK_HOLDERS.has(rest.type ?? '');
  const item = rest.type === 'listItem' || rest.type === 'taskItem';
  const content = (rest.content ?? [])
    .filter((child, index) => !holds || (item && index === 0) || !isUnwrittenBlank(child))
    .map(withoutUnwrittenBlanks)
    .filter((child) => child !== null);
  if (rest.type === 'blockquote' && content.length === 0) {
    return null;
  }
  return rest.content === undefined ? rest : { ...rest, content };
}

/**
 * A document as read, without the empty paragraphs Tiptap's reader makes of
 * the blank lines between blocks (two in a row, or more), which the server
 * collapses: at its top and in its quotes, lists' items and tasks, only a
 * paragraph the text wrote stays, and a quote of nothing goes
 * ({@link withoutUnwrittenBlanks}). So a text
 * stored or pasted with extra blank lines shows in the editor as readers see
 * it, and saving it doesn't add blank lines readers didn't have. The notes
 * are taken off.
 *
 * @param doc - The document as read.
 * @returns The same, without them.
 */
export function withUnwrittenBlanksLeftOut(doc: JSONContent): JSONContent {
  return withoutUnwrittenBlanks(doc) ?? { ...doc, content: [] };
}

/**
 * A document without the blank paragraphs ({@link isBlank}) at its start and
 * its end, which are written as nothing, like the spaces around a text: the
 * editor keeps an empty one after a table or a list that ends the text.
 *
 * @param doc - The document.
 * @returns The same, without them.
 */
export function withoutBlankEdges(doc: JSONContent): JSONContent {
  const blocks = doc.content ?? [];
  /**
   * Whether a block is a blank paragraph.
   *
   * @param block - The block.
   * @returns Whether it is.
   */
  const blank = (block: JSONContent | undefined) =>
    block?.type === 'paragraph' && isBlank(block.content);
  let start = 0;
  let end = blocks.length;
  while (start < end && blank(blocks[start])) {
    start += 1;
  }
  while (end > start && blank(blocks[end - 1])) {
    end -= 1;
  }
  return start === 0 && end === blocks.length ? doc : { ...doc, content: blocks.slice(start, end) };
}
