/**
 * @file Lists written so the server reads them as the editor holds them:
 * two bullet lists or two numbered lists, one right after the other (or
 * with only a paragraph between them that's written as nothing), would be
 * read as one list, its numbers running on. Markdown starts a new list where its
 * marker changes, so a list right after another of its kind is marked to be
 * written with the other marker (`*` for `-`, `1)` for `1.`), which the list
 * items' writers in `editor-extensions.ts` follow. An item whose first line
 * shows nothing after its marker is written with a no-break space as its
 * words where a reader would otherwise take it for something else: a task
 * (`- [x] ` is the text "[x]"), or an item that a paragraph follows (an item
 * that starts with two empty lines ends there), and read back as an item
 * without words.
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { JSONContent } from '@tiptap/react';

import { withLineEndsTrimmed } from './editor-line-starts';

/**
 * The lists that are written apart, by their marker. A list of things to
 * do isn't: the editor reads two of them with different markers as one,
 * and holds a list that mixes tasks and bullets (which the server reads as
 * one) as two, which are better kept one on the server.
 */
const LIST_MARKERS: Readonly<Record<string, 'bullet' | 'number'>> = {
  bulletList: 'bullet',
  orderedList: 'number',
};

/**
 * Whether a block is a paragraph that's written as nothing: empty, or only
 * line breaks and spaces, which the paragraph leaves out
 * ({@link withLineEndsTrimmed}).
 *
 * @param block - The block.
 * @returns Whether it is.
 */
function isWrittenAsNothing(block: JSONContent): boolean {
  return block.type === 'paragraph' && withLineEndsTrimmed(block.content ?? []).length === 0;
}

/**
 * A document with each list that follows a list of the same kind marked
 * `apart`, to be written with the other marker, so the server reads two
 * lists where the editor has two. Only every other list of a run is marked,
 * so the markers alternate.
 *
 * @param node - The document, or a block in it.
 * @returns The same, its lists marked.
 */
export function withListsApart(node: JSONContent): JSONContent {
  if (node.content === undefined) {
    return node;
  }
  let previous: { marker: 'bullet' | 'number'; apart: boolean } | null = null;
  const content = node.content.map((child) => {
    const block = withListsApart(child);
    const marker = child.type === undefined ? undefined : LIST_MARKERS[child.type];
    if (marker === undefined) {
      if (!isWrittenAsNothing(child)) {
        previous = null;
      }
      return block;
    }
    const apart = previous?.marker === marker && !previous.apart;
    previous = { marker, apart };
    return apart ? { ...block, attrs: { ...block.attrs, apart: true } } : block;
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
 * keeps in the item: a list, a quote, code and a rule (written `***` in an
 * item, which is never a heading's underline). A paragraph or a table is
 * written after a blank line, and an item that starts with two empty lines
 * ends there; and the editor's reader took a heading there for the item's
 * words.
 */
const KEPT_AFTER_A_BARE_MARKER: ReadonlySet<string> = new Set([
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

/**
 * A list item's first line as written when it shows nothing after the
 * marker: a first paragraph that's empty, only spaces, tabs or line breaks,
 * or a no-break space typed alone is written as nothing after it
 * (`itemHelpers` in `editor-extensions.ts`).
 */
const BARE_ITEM_LINE = /^([-*+]|\d{1,9}[.)]) (?=\n|$)/;

/** A task's first line as written when it shows nothing after the box, as {@link BARE_ITEM_LINE}. */
const BARE_TASK_LINE = /^(- \[[ x]\] )(?=\n|$)/;

/**
 * A list item as written, its first line decided by what it shows: when
 * nothing follows the marker on it ({@link BARE_ITEM_LINE}), the marker alone
 * (`1.⏎   - b`), which every reader takes for an item; or {@link NO_WORDS}
 * after it where a reader would otherwise lose what follows: in a nested
 * list, which starts right under the words above, where an empty item can't
 * start a list, and before a block that wouldn't stay in the item
 * ({@link staysAfterABareMarker}), such as a paragraph after a blank line
 * (an item that starts with two empty lines ends there).
 *
 * @param written - The item as Tiptap wrote it.
 * @param item - The item, as the editor's JSON.
 * @param nested - Whether its list is inside another.
 * @returns The item, its first line kept.
 */
export function withItemsFirstLine(written: string, item: JSONContent, nested: boolean): string {
  const next = item.content?.[1];
  const needsWords = nested || (next !== undefined && !staysAfterABareMarker(next));
  return written.replace(BARE_ITEM_LINE, needsWords ? `$1 ${NO_WORDS}` : '$1');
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
 * A list item or a task as read, its first paragraph empty when it holds
 * only a no-break space, as Tiptap reads a paragraph of only one: what an
 * item without words is written with ({@link NO_WORDS}), and a space no one
 * sees. So an item written without words reads back without words, and
 * saving it again writes the same text.
 *
 * @param item - The item, as the editor's JSON.
 * @returns The same, its first paragraph empty if it held only a no-break space.
 */
export function withNoWordsRead(item: JSONContent): JSONContent {
  const [first, ...rest] = item.content ?? [];
  const only = first?.type === 'paragraph' ? first.content : undefined;
  const nothingButASpace =
    only?.length === 1 &&
    only[0]?.type === 'text' &&
    only[0].text === '\u00a0' &&
    (only[0].marks ?? []).length === 0;
  return nothingButASpace ? { ...item, content: [{ ...first, content: [] }, ...rest] } : item;
}

/**
 * What the reader notes on a list it makes, of the list it came from in the
 * text, so lists it made of one list there are joined again
 * ({@link withBoxListsJoined}).
 */
export interface ListSource {
  /** The list as written, the same for every list made of it. */
  listSource?: string;
  /** The marker its items are written with (`-`, `*` or `+`). */
  listMarker?: string;
  /**
   * The marker of the list it goes on in, when it's the last of the lists
   * made of a list of tasks and a bullet list with that marker may follow
   * it: the same list in the text.
   */
  joinsNextWith?: string;
}

/**
 * Whether a list the reader made goes on in the bullet list after it, as
 * one list in the text: both made of the same list there, or the one
 * before ends a list of tasks that the next goes on (same marker).
 *
 * @param previous - The list before.
 * @param next - The list after it.
 * @returns Whether they're one list.
 */
function goesOnIn(previous: JSONContent & ListSource, next: JSONContent & ListSource): boolean {
  if (previous.type !== 'bulletList' || next.type !== 'bulletList') {
    return false;
  }
  return (
    (previous.listSource !== undefined && previous.listSource === next.listSource) ||
    (previous.joinsNextWith !== undefined && previous.joinsNextWith === next.listMarker)
  );
}

/**
 * A node as the reader made it, without the notes it took of where its
 * lists came from ({@link ListSource}).
 *
 * @param node - The node.
 * @returns The same, without them.
 */
function withoutListSource(node: JSONContent & ListSource): JSONContent {
  const rest: JSONContent & ListSource = { ...node };
  delete rest.listSource;
  delete rest.listMarker;
  delete rest.joinsNextWith;
  return rest;
}

/**
 * Blocks with the bullet lists among them that are one list in the text
 * joined, and so inside each of them, the notes on the blocks themselves
 * kept for their own joining ({@link withBoxListsJoined}).
 *
 * @param blocks - The blocks, as the reader made them.
 * @returns The same, their lists joined.
 */
function joinedLists(blocks: readonly (JSONContent & ListSource)[]): (JSONContent & ListSource)[] {
  const joined: (JSONContent & ListSource)[] = [];
  blocks.forEach((block) => {
    const previous = joined.at(-1);
    const read =
      block.content === undefined
        ? block
        : { ...block, content: joinedLists(block.content).map(withoutListSource) };
    if (previous !== undefined && goesOnIn(previous, read)) {
      joined[joined.length - 1] = {
        ...previous,
        content: [...(previous.content ?? []), ...(read.content ?? [])],
        listSource: read.listSource,
        joinsNextWith: read.joinsNextWith,
      };
    } else {
      joined.push(read);
    }
  });
  return joined;
}

/**
 * A document as the reader made it, with the bullet lists it made of one
 * list in the text joined again: a box with no words is a bullet list's
 * item (text to the server), which the reader of a list of tasks, or Tiptap
 * splitting a list that mixes tasks and bullets, makes a list of its own,
 * though it stands among bullet items in one list (`- [x] ⏎- a`). Kept
 * apart, the editor would show two lists, and write them apart (`* a`,
 * {@link withListsApart}). Lists of tasks stay lists of their own, as the
 * editor can't mix kinds of item. The notes are taken off.
 *
 * @param node - The document, or a node in it.
 * @returns The same, its lists joined.
 */
export function withBoxListsJoined(node: JSONContent): JSONContent {
  return node.content === undefined
    ? withoutListSource(node)
    : { ...withoutListSource(node), content: joinedLists(node.content).map(withoutListSource) };
}
