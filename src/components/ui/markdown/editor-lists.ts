/**
 * @file Lists written so the server reads them as the editor holds them:
 * two bullet lists, two lists of things to do or two numbered lists, one
 * right after the other, would be read as one list, its numbers running on.
 * Markdown starts a new list where its marker changes, so a list right after
 * another of its kind is marked to be written with the other marker (`*` for
 * `-`, `1)` for `1.`), which the list items' and tasks' writers in
 * `editor-extensions.ts` follow; bullets and things to do share a marker.
 * The editor can't mix kinds of item, so it holds a list of the text that
 * mixes them as one list for each run of a kind, each after the first marked
 * `joined` ({@link JOINED}): a list so marked is written as one list with
 * the one before it, which stays one list on the server, its items as close
 * as they were. An item whose first line
 * shows nothing after its marker is written with a no-break space as its
 * words where a reader would otherwise take it for something else: a task
 * (`- [x] ` is the text "[x]"), or an item that a paragraph follows (an item
 * that starts with two empty lines ends there), and read back as an item
 * without words. A paragraph after a rule, a heading or code in an item is
 * written on the next line ({@link withWordsRightUnder}), so the list stays
 * tight. How lists are read is in `editor-list-reading.ts`.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

import { isBlank } from './editor-blank-lines';

/** The lists that are written apart, by their marker: a bullet list's and a list of things to do's are alike. */
const LIST_MARKERS: Readonly<Record<string, 'bullet' | 'number'>> = {
  bulletList: 'bullet',
  taskList: 'bullet',
  orderedList: 'number',
};

/**
 * The attribute of a bullet list or a list of things to do that goes on the
 * list right before it in the text it was read from (`EditorTaskList` reads
 * a list with both kinds of item as one list for each run of a kind).
 */
export const JOINED = 'joined';

/**
 * A document with each list that follows a list it shares a marker with
 * (bullets and things to do share theirs) marked `apart`, to be written with
 * the other marker, so the server reads two lists where the editor has two.
 * Only every other list of a run is marked, so the markers alternate. A list
 * marked {@link JOINED} right after a list of the other kind is joined to it
 * instead, one list to be written with its items one under the other, as
 * the one list of the text it was read from: written as two blocks, a blank
 * line between, the server's list would be loose. Any other block between
 * two lists keeps them apart by itself, a blank paragraph too (it's written
 * as a no-break space, `editor-blank-lines.ts`).
 *
 * @param node - The document, or a block in it.
 * @returns The same, its lists marked and joined.
 */
export function withListsApart(node: JSONContent): JSONContent {
  if (node.content === undefined) {
    return node;
  }
  let previous: {
    type: string;
    marker: 'bullet' | 'number';
    apart: boolean;
    at: number;
    /** Its items and those of the lists joined to it, once one is: an array of its own, each run's items added to it. */
    items?: JSONContent[];
  } | null = null;
  const content: JSONContent[] = [];
  node.content.forEach((child) => {
    const block = withListsApart(child);
    const type = child.type ?? '';
    const marker = LIST_MARKERS[type];
    if (marker === undefined) {
      previous = null;
      content.push(block);
      return;
    }
    const last = content.at(-1);
    const otherKind = previous?.marker === marker && previous.type !== type;
    if (
      otherKind &&
      child.attrs?.[JOINED] === true &&
      previous?.at === content.length - 1 &&
      last
    ) {
      // Another run of the list before: one list of the text, written as one, with its marker.
      const items = previous.items ?? [...(last.content ?? [])];
      items.push(...(block.content ?? []));
      content[content.length - 1] = { ...last, type: 'bulletList', content: items };
      previous = { ...previous, type, items };
      return;
    }
    // A list after one with its marker starts a list of its own, with the other marker.
    const apart = previous?.marker === marker && !previous.apart;
    previous = { type, marker, apart, at: content.length };
    content.push(apart ? { ...block, attrs: { ...block.attrs, apart: true } } : block);
  });
  return { ...node, content };
}

/**
 * Whether the list an item is in is to be written with the other marker
 * ({@link withListsApart}).
 *
 * @param list - The list's attributes, as the writer hands them to its items.
 * @returns Whether it is.
 */
export function isListApart(list: unknown): boolean {
  return typeof list === 'object' && list !== null && 'apart' in list && list.apart === true;
}

/**
 * A list item as written, with the other marker: `*` for `-`, and `)` after
 * a number in place of `.`.
 *
 * @param item - The item as Tiptap wrote it.
 * @returns The item with the other marker.
 */
export function withOtherMarker(item: string): string {
  if (item.startsWith('-')) {
    return `*${item.slice(1)}`;
  }
  return item.replace(/^(\d+)\./, '$1)');
}

/** The words an item without words is written with: a no-break space, as Tiptap writes a nested one. */
export const NO_WORDS = '&nbsp;';

/**
 * The blocks that may follow an item's marker on the next line when its
 * first line has nothing after the marker (`1.⏎   - b`), which every reader
 * keeps in the item: a list, a quote, code, a rule (written `***` in an
 * item, which is never a heading's underline) and a heading (`-⏎  # a`,
 * which the editor's reader takes back as an item without words before the
 * heading). A paragraph or a table is written after a blank line, and an
 * item that starts with two empty lines ends there.
 */
const KEPT_AFTER_A_BARE_MARKER: ReadonlySet<string> = new Set([
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
  'horizontalRule',
]);

/**
 * Whether a block is a numbered list that starts at another number than 1
 * (0 too), which Markdown doesn't let start right under a paragraph (`99. x`
 * there is more of the paragraph's words), so it needs a blank line before it.
 *
 * @param block - The block.
 * @returns Whether it is.
 */
export function startsAtOtherNumber(block: JSONContent): boolean {
  const start: unknown = block.attrs?.start;
  return block.type === 'orderedList' && typeof start === 'number' && start !== 1;
}

/**
 * Whether a block stays in a list item after the item's marker alone, on
 * the next line: one of {@link KEPT_AFTER_A_BARE_MARKER}, but not a numbered
 * list that's written after a blank line ({@link startsAtOtherNumber}).
 *
 * @param block - The block after the item's first paragraph.
 * @returns Whether it stays.
 */
function staysAfterABareMarker(block: JSONContent): boolean {
  return KEPT_AFTER_A_BARE_MARKER.has(block.type ?? '') && !startsAtOtherNumber(block);
}

/** The blocks that a line right under them can't go on in: a rule, a heading and code. */
const ENDS_AT_ITS_LAST_LINE: ReadonlySet<string> = new Set([
  'horizontalRule',
  'heading',
  'codeBlock',
]);

/** The blocks whose end is their last block's: a quotation, and a list and its items. */
const ENDS_IN_ITS_LAST_BLOCK: ReadonlySet<string> = new Set([
  'blockquote',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
]);

/**
 * Whether a paragraph may follow a block in a list item on the next line: a
 * rule, a heading, code, or a quotation or list that ends in one of them.
 * Words right under other words, a table, or a quotation or list that ends in
 * words would be more of those.
 *
 * @param block - The block before the paragraph.
 * @returns Whether it may.
 */
function letsWordsRightUnder(block: JSONContent | undefined): boolean {
  const type = block?.type ?? '';
  return ENDS_IN_ITS_LAST_BLOCK.has(type)
    ? letsWordsRightUnder(block?.content?.at(-1))
    : ENDS_AT_ITS_LAST_LINE.has(type);
}

/** What a paragraph to be written right under the block before it is called while its item is written. */
export const WORDS_RIGHT_UNDER = 'wordsRightUnder';

/**
 * A list item with each paragraph that may follow the block before it on the
 * next line ({@link letsWordsRightUnder}) named {@link WORDS_RIGHT_UNDER}:
 * Tiptap writes a blank line before every paragraph in an item, which makes
 * the whole list loose on the server (its items apart), where it was read
 * from a tight one (`- a⏎  ***⏎  b`), and none before any other block. The
 * item's writer names it a paragraph again when it writes it.
 *
 * @param item - The item, as the editor's JSON.
 * @returns The item, to be written by Tiptap.
 */
export function withWordsRightUnder(item: JSONContent): JSONContent {
  return {
    ...item,
    content: item.content?.map((block, at, blocks) =>
      block.type === 'paragraph' && letsWordsRightUnder(blocks[at - 1])
        ? { ...block, type: WORDS_RIGHT_UNDER }
        : block,
    ),
  };
}

/**
 * A list item's first line as written when it shows nothing after the
 * marker: a first paragraph that's empty, only spaces, tabs or line breaks,
 * or a no-break space typed alone is written as nothing after it
 * (`itemHelpers` in `editor-extensions.ts`), and Tiptap writes the reference
 * of one after the marker of a nested item whose first paragraph is empty
 * (`&nbsp;`, where marked took a marker alone for a heading's underline).
 */
const BARE_ITEM_LINE = /^([-*+]|\d{1,9}[.)]) (?:&nbsp;)?(?=\n|$)/;

/** A task's first line as written when it shows nothing after the box, as {@link BARE_ITEM_LINE}. */
const BARE_TASK_LINE = /^(- \[[ x]\] )(?=\n|$)/;

/**
 * A list item as written, its first line decided by what it shows: when
 * nothing follows the marker on it ({@link BARE_ITEM_LINE}), the marker alone
 * (`1.⏎   - b`, `-⏎  # a`), which every reader takes for an item, and which
 * shows no line above the block (a no-break space would show as an empty
 * line); or {@link NO_WORDS} after it where a reader would otherwise lose
 * what follows: before a block that wouldn't stay in the item
 * ({@link staysAfterABareMarker}), such as a paragraph after a blank line
 * (an item that starts with two empty lines ends there), and alone in a
 * nested list, which starts right under the words above, where an empty item
 * can't start a list. A nested list whose first item has a block that stays
 * is written after a blank line ({@link startsWithItemWithoutWords}), so the
 * marker alone starts it.
 *
 * @param written - The item as Tiptap wrote it.
 * @param item - The item, as the editor's JSON.
 * @param nested - Whether its list is inside another.
 * @returns The item, its first line kept.
 */
export function withItemsFirstLine(written: string, item: JSONContent, nested: boolean): string {
  const next = item.content?.[1];
  const needsWords = next === undefined ? nested : !staysAfterABareMarker(next);
  return written.replace(BARE_ITEM_LINE, needsWords ? `$1 ${NO_WORDS}` : '$1');
}

/**
 * Whether a block is a bullet or numbered list whose first item shows no
 * words and then holds a block that stays after a marker alone
 * ({@link staysAfterABareMarker}): written inside an item after words, such
 * a list needs a blank line above it, as an empty item can't start a list
 * right under words, and the item is written with its marker alone
 * ({@link withItemsFirstLine}).
 *
 * @param block - The block.
 * @returns Whether it is.
 */
export function startsWithItemWithoutWords(block: JSONContent): boolean {
  if (block.type !== 'bulletList' && block.type !== 'orderedList') {
    return false;
  }
  const [words, next] = block.content?.[0]?.content ?? [];
  return (
    words?.type === 'paragraph' &&
    isBlank(words.content) &&
    next !== undefined &&
    staysAfterABareMarker(next)
  );
}

/**
 * The list a block starts with, through the quotations it starts with: a
 * list right inside a quotation starts on the quotation's first line, so
 * where the quotation breaks into words above, so does the list.
 *
 * @param block - The block.
 * @returns The list, or the block itself where it starts with none.
 */
export function listAtTheStart(block: JSONContent): JSONContent {
  let start = block;
  while (start.type === 'blockquote' && start.content?.[0] !== undefined) {
    [start] = start.content;
  }
  return start;
}

/**
 * A task as written, with {@link NO_WORDS} as its words when nothing
 * follows its box on its first line ({@link BARE_TASK_LINE}): the server
 * takes a box with nothing after it (`- [x] `) for the text "[x]".
 *
 * @param written - The task as Tiptap wrote it.
 * @returns The task, with words after its box.
 */
export function withTasksFirstLine(written: string): string {
  return written.replace(BARE_TASK_LINE, `$1${NO_WORDS}`);
}

/**
 * A list item or a task as read, its first paragraph empty when it shows
 * nothing, as Tiptap reads a paragraph of only a no-break space: what an
 * item without words is written with ({@link NO_WORDS}), and a space no one
 * sees. A first paragraph of blank lines (`&nbsp;  \n&nbsp;`, as a blank
 * paragraph is written) keeps only its line breaks. So an item written
 * without words reads back without words, and saving it again writes the
 * same text.
 *
 * @param item - The item, as the editor's JSON.
 * @returns The same, its first paragraph without words if it showed nothing.
 */
export function withNoWordsRead(item: JSONContent): JSONContent {
  const [first, ...rest] = item.content ?? [];
  const words = first?.type === 'paragraph' ? first.content : undefined;
  if (words === undefined || words.length === 0 || !isBlank(words)) {
    return item;
  }
  const lineBreaks = words.filter((node) => node.type === 'hardBreak');
  return { ...item, content: [{ ...first, content: lineBreaks }, ...rest] };
}
