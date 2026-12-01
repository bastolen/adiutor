/**
 * @file The blocks Markdown writes on one line, a heading and a table's
 * cells, kept on one line in the editor too. The server can't show a line
 * break in them: a heading's ends at its line, so `## a  \n- x` became a
 * heading and a list, and a cell's was written `<br>`, which the server shows
 * as text. So a line break there becomes a space, and a cell's paragraphs,
 * lists and code join into one paragraph, with a space between them. The
 * editor does it as the content changes (`oneLineBlocks` in
 * `editor-extensions.ts`), and writes it so again when a text is saved.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

/** The blocks Markdown writes on one line: a heading, and a table's cells. */
export const ONE_LINE_BLOCKS: ReadonlySet<string> = new Set([
  'heading',
  'tableCell',
  'tableHeader',
]);

/** A table's cells, which hold blocks in the editor and one line in Markdown. */
export const TABLE_CELLS: ReadonlySet<string> = new Set(['tableCell', 'tableHeader']);

/** The blocks of text a cell's line is made of; any other block is read for those inside it. */
const TEXT_BLOCKS: ReadonlySet<string> = new Set(['paragraph', 'heading']);

/**
 * A space in place of a line break, with the break's formatting, so bold
 * around it stays bold.
 *
 * @param lineBreak - The line break.
 * @returns The space.
 */
function spaceFor(lineBreak: JSONContent): JSONContent {
  return lineBreak.marks === undefined
    ? { type: 'text', text: ' ' }
    : { type: 'text', text: ' ', marks: lineBreak.marks };
}

/**
 * A block's words with each line break a space: a hard break, and a line's
 * end in a text (a block of code pasted into a sentence leaves them).
 *
 * @param content - The block's words, mentions and images.
 * @returns The same, without a line break.
 */
function withoutLineBreaks(content: readonly JSONContent[]): JSONContent[] {
  return content.map((node) => {
    if (node.type === 'hardBreak') {
      return spaceFor(node);
    }
    return node.type === 'text' && node.text?.includes('\n') === true
      ? { ...node, text: node.text.replace(/\n/g, ' ') }
      : node;
  });
}

/**
 * A block of code as code on one line: its lines joined with spaces.
 *
 * @param block - The block of code.
 * @returns Its text as inline code, or nothing for an empty block.
 */
function codeOnOneLine(block: JSONContent): JSONContent[] {
  const text = (block.content ?? [])
    .map((node) => node.text ?? '')
    .join('')
    .replace(/\n/g, ' ');
  return text === '' ? [] : [{ type: 'text', text, marks: [{ type: 'code' }] }];
}

/**
 * The lines of words in blocks, in order: one for each paragraph, heading
 * or block of code, also inside lists and quotes.
 *
 * @param blocks - The blocks.
 * @returns Each line's words, without line breaks.
 */
function linesIn(blocks: readonly JSONContent[]): JSONContent[][] {
  return blocks.flatMap((block) => {
    if (block.type === 'codeBlock') {
      return [codeOnOneLine(block)];
    }
    if (block.type !== undefined && TEXT_BLOCKS.has(block.type)) {
      return [withoutLineBreaks(block.content ?? [])];
    }
    return linesIn(block.content ?? []);
  });
}

/**
 * A heading or a table's cell on one line, as Markdown writes it: a line
 * break is a space, and a cell holds one paragraph, its blocks' words joined
 * with a space. Any other block is given back as it is.
 *
 * @param block - The block, as the editor's JSON.
 * @returns The block on one line.
 */
export function onOneLine(block: JSONContent): JSONContent {
  if (block.type === 'heading') {
    return block.content === undefined
      ? block
      : { ...block, content: withoutLineBreaks(block.content) };
  }
  if (block.type === undefined || !TABLE_CELLS.has(block.type)) {
    return block;
  }
  const words = linesIn(block.content ?? [])
    .filter((line) => line.length > 0)
    .flatMap((line, index) => (index === 0 ? line : [{ type: 'text', text: ' ' }, ...line]));
  const paragraph: JSONContent =
    words.length === 0 ? { type: 'paragraph' } : { type: 'paragraph', content: words };
  return { ...block, content: [paragraph] };
}

/**
 * A document with every heading and table cell on one line ({@link onOneLine}):
 * what's written when a text is saved, so no line break reaches the server
 * where it can't show one, whatever the editor holds.
 *
 * @param node - The document, or a block in it.
 * @returns The same, its headings and cells on one line.
 */
export function withBlocksOnOneLine(node: JSONContent): JSONContent {
  if (node.type !== undefined && ONE_LINE_BLOCKS.has(node.type)) {
    return onOneLine(node);
  }
  return node.content === undefined
    ? node
    : { ...node, content: node.content.map(withBlocksOnOneLine) };
}
