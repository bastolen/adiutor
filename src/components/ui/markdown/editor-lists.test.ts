/**
 * @file Tests for writing lists so the server doesn't read two as one.
 */
import { describe, expect, it } from 'vitest';

import { isListApart, withListsApart, withOtherMarker } from './editor-lists';

/**
 * A list of one item.
 *
 * @param type - The kind of list.
 * @returns The list, as the editor's JSON.
 */
const list = (type: string) => ({ type, content: [{ type: 'listItem' }] });

describe('withListsApart', () => {
  it('marks every other list in a run of lists of the same kind', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [list('bulletList'), list('bulletList'), list('bulletList')],
    });

    expect(marked.content?.map((block) => isListApart(block.attrs))).toEqual([false, true, false]);
  });

  it('leaves lists of things to do as they are, which the editor reads apart by itself', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [list('bulletList'), list('taskList'), list('taskList'), list('bulletList')],
    });

    expect(marked.content?.map((block) => isListApart(block.attrs))).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('looks past a paragraph of only line breaks and spaces, which is written as nothing too', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [
        list('bulletList'),
        { type: 'paragraph', content: [{ type: 'hardBreak' }, { type: 'text', text: ' ' }] },
        list('bulletList'),
      ],
    });

    expect(isListApart(marked.content?.[2]?.attrs)).toBe(true);
  });

  it('looks past an empty paragraph, which is written as nothing', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [list('orderedList'), { type: 'paragraph' }, list('orderedList')],
    });

    expect(isListApart(marked.content?.[2]?.attrs)).toBe(true);
  });

  it('leaves lists apart that something already stands between, or of another kind', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [
        list('bulletList'),
        { type: 'paragraph', content: [{ type: 'text', text: 'Between' }] },
        list('bulletList'),
        list('orderedList'),
      ],
    });

    expect(marked.content?.map((block) => isListApart(block.attrs))).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('marks lists inside a list item too, keeping their own attributes', () => {
    const marked = withListsApart({
      type: 'listItem',
      content: [
        { type: 'paragraph' },
        list('orderedList'),
        { type: 'orderedList', attrs: { start: 3 }, content: [] },
      ],
    });

    expect(marked.content?.[2]?.attrs).toEqual({ start: 3, apart: true });
  });
});

describe('withOtherMarker', () => {
  it.each([
    ['a bullet', '- One\n  - Two', '* One\n  - Two'],
    ['a thing to do', '- [x] One', '* [x] One'],
    ['a number', '10. One', '10) One'],
  ])('writes %s with the other marker', (_what, item, written) => {
    expect(withOtherMarker(item)).toBe(written);
  });
});
