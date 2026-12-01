/**
 * @file Tests for writing lists so the server doesn't read two as one, and
 * items without words so they stay items.
 */
import type { JSONContent } from '@tiptap/react';
import { describe, expect, it } from 'vitest';

import {
  isListApart,
  startsAtOtherNumber,
  withBoxListsJoined,
  withItemsFirstLine,
  withListsApart,
  withNoWordsRead,
  withOtherMarker,
  withTasksFirstLine,
} from './editor-lists';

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

/**
 * A list item.
 *
 * @param blocks - Its blocks after its first paragraph, which is empty unless one is given.
 * @returns The item, as the editor's JSON.
 */
const item = (...blocks: JSONContent[]): JSONContent => ({
  type: 'listItem',
  content: blocks[0]?.type === 'paragraph' ? blocks : [{ type: 'paragraph' }, ...blocks],
});

describe('withItemsFirstLine', () => {
  it.each([
    ['a paragraph', { type: 'paragraph' }, '- \n\n  b', '- &nbsp;\n\n  b'],
    ['a heading', { type: 'heading', attrs: { level: 2 } }, '- \n  ## b', '- &nbsp;\n  ## b'],
    ['a table', { type: 'table' }, '- \n  \n  | b |', '- &nbsp;\n  \n  | b |'],
    [
      'a numbered list from 99',
      { type: 'orderedList', attrs: { start: 99 } },
      '1. \n   \n   99. b',
      '1. &nbsp;\n   \n   99. b',
    ],
  ])(
    'writes a no-break space on an item’s empty first line before %s',
    (_what, block, written, kept) => {
      const before = { type: 'listItem', content: [{ type: 'paragraph' }, block] };

      expect(withItemsFirstLine(written, before, false)).toBe(kept);
    },
  );

  it.each([
    ['a bullet list', { type: 'bulletList' }, '- \n  - b', '-\n  - b'],
    [
      'a numbered list',
      { type: 'orderedList', attrs: { start: 1 } },
      '1. \n   1. b',
      '1.\n   1. b',
    ],
    ['a list of things to do', { type: 'taskList' }, '- \n  - [ ] b', '-\n  - [ ] b'],
    ['a quote', { type: 'blockquote' }, '- \n  > b', '-\n  > b'],
    ['code', { type: 'codeBlock' }, '- \n  ```\n  b\n  ```', '-\n  ```\n  b\n  ```'],
    ['a rule', { type: 'horizontalRule' }, '- \n  ***', '-\n  ***'],
  ])('writes the marker alone before %s', (_what, block, written, kept) => {
    expect(withItemsFirstLine(written, item(block), false)).toBe(kept);
  });

  it('writes the marker alone for an item with nothing more', () => {
    expect(withItemsFirstLine('- ', item(), false)).toBe('-');
    expect(withItemsFirstLine('10. ', item(), false)).toBe('10.');
  });

  it('writes a no-break space for a nested item, which a marker alone can’t start', () => {
    expect(withItemsFirstLine('- ', item(), true)).toBe('- &nbsp;');
  });

  it('leaves a first line with words, or a reference, as it is', () => {
    const next = item({ type: 'paragraph' }, { type: 'paragraph' });

    expect(withItemsFirstLine('- One\n\n  b', next, false)).toBe('- One\n\n  b');
    expect(withItemsFirstLine('- &#x20;\n\n  b', next, false)).toBe('- &#x20;\n\n  b');
    expect(withItemsFirstLine('- \\\n  b', next, false)).toBe('- \\\n  b');
  });
});

describe('withTasksFirstLine', () => {
  it.each([
    ['the task’s end', '- [ ] ', '- [ ] &nbsp;'],
    ['a nested task', '- [x] \n  - [ ] b', '- [x] &nbsp;\n  - [ ] b'],
  ])('writes a no-break space after a box followed by %s', (_what, written, kept) => {
    expect(withTasksFirstLine(written)).toBe(kept);
  });

  it('leaves a task with words as it is', () => {
    expect(withTasksFirstLine('- [x] Call back')).toBe('- [x] Call back');
  });
});

describe('startsAtOtherNumber', () => {
  it('tells a numbered list from another number than 1', () => {
    expect(startsAtOtherNumber({ type: 'orderedList', attrs: { start: 99 } })).toBe(true);
    expect(startsAtOtherNumber({ type: 'orderedList', attrs: { start: 0 } })).toBe(true);
    expect(startsAtOtherNumber({ type: 'orderedList', attrs: { start: 1 } })).toBe(false);
    expect(startsAtOtherNumber({ type: 'bulletList', attrs: { start: 99 } })).toBe(false);
  });
});

describe('withNoWordsRead', () => {
  it('reads a first paragraph of only a no-break space as empty, keeping the rest', () => {
    const read = withNoWordsRead({
      type: 'taskItem',
      attrs: { checked: true },
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '\u00a0' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
      ],
    });

    expect(read).toEqual({
      type: 'taskItem',
      attrs: { checked: true },
      content: [
        { type: 'paragraph', content: [] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Two' }] },
      ],
    });
  });

  it.each([
    ['words', [{ type: 'text', text: 'One' }]],
    ['two no-break spaces', [{ type: 'text', text: '\u00a0\u00a0' }]],
    ['a no-break space in bold', [{ type: 'text', text: '\u00a0', marks: [{ type: 'bold' }] }]],
  ])('leaves a first paragraph of %s as it is', (_what, content) => {
    const read = { type: 'listItem', content: [{ type: 'paragraph', content }] };

    expect(withNoWordsRead(read)).toBe(read);
  });
});

describe('withBoxListsJoined', () => {
  /**
   * A bullet list of one item, with what the reader noted of where it came from.
   *
   * @param text - The item's words.
   * @param notes - The notes.
   * @returns The list, as the editor's JSON.
   */
  const bullets = (text: string, notes: Record<string, string> = {}): JSONContent => ({
    type: 'bulletList',
    content: [
      { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    ],
    ...notes,
  });

  /**
   * The words of a document's lists, each list's items joined with commas.
   *
   * @param doc - The document.
   * @returns Each list's items.
   */
  const lists = (doc: JSONContent) =>
    (doc.content ?? []).map((block) =>
      (block.content ?? []).map((entry) => entry.content?.[0]?.content?.[0]?.text).join(','),
    );

  it('joins the bullet lists made of one list in the text, and takes the notes off', () => {
    const joined = withBoxListsJoined({
      type: 'doc',
      content: [
        bullets('a', { listSource: '- a\n- [x]\n- b' }),
        bullets('[x]', { listSource: '- a\n- [x]\n- b' }),
        bullets('b', { listSource: '- a\n- [x]\n- b' }),
      ],
    });

    expect(lists(joined)).toEqual(['a,[x],b']);
    expect(JSON.stringify(joined)).not.toMatch(/listSource|listMarker|joinsNextWith/);
  });

  it('joins a list of boxes that ends a list of tasks with a bullet list of its marker after it', () => {
    const joined = withBoxListsJoined({
      type: 'doc',
      content: [
        { type: 'taskList', listSource: '- [ ] t\n- [x] ' },
        bullets('[x]', { listSource: '- [ ] t\n- [x] ', joinsNextWith: '-' }),
        bullets('a', { listSource: '- a', listMarker: '-' }),
      ],
    });

    expect(joined.content?.map((block) => block.type)).toEqual(['taskList', 'bulletList']);
    expect(lists(joined)[1]).toBe('[x],a');
  });

  it.each([
    ['another marker', bullets('a', { listSource: '* a', listMarker: '*' })],
    ['lists from other lists', bullets('a', { listSource: '- a', listMarker: '-' })],
  ])('keeps bullet lists apart that come from %s', (_what, next) => {
    const joined = withBoxListsJoined({
      type: 'doc',
      content: [bullets('[x]', { listSource: '- [x] ', joinsNextWith: '+' }), next],
    });

    expect(joined.content).toHaveLength(2);
  });

  it('joins lists inside other blocks too', () => {
    const joined = withBoxListsJoined({
      type: 'doc',
      content: [
        {
          type: 'blockquote',
          content: [bullets('a', { listSource: 'x' }), bullets('[ ]', { listSource: 'x' })],
        },
      ],
    });

    expect(joined.content?.[0]?.content).toHaveLength(1);
  });
});
