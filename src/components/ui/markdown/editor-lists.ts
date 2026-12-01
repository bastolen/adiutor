/**
 * @file Lists written so the server reads them as the editor holds them:
 * two bullet lists or two numbered lists, one right after the other (or
 * with only a paragraph between them that's written as nothing), would be
 * read as one list, its numbers running on. Markdown starts a new list where its
 * marker changes, so a list right after another of its kind is marked to be
 * written with the other marker (`*` for `-`, `1)` for `1.`), which the list
 * items' writers in `editor-extensions.ts` follow. Loaded only with the
 * editor (`MarkdownField`'s `import()`).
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
