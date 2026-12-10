/**
 * @file Tests for writing lists so the server doesn't read two as one,
 * items without words so they stay items, and words right under the block
 * before them, so the list stays tight.
 */
import type { JSONContent } from '@tiptap/react';
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import {
  isListApart,
  JOINED,
  listAtTheStart,
  startsAtOtherNumber,
  withItemsFirstLine,
  withListsApart,
  withNoWordsRead,
  withOtherMarker,
  withTasksFirstLine,
  withWordsRightUnder,
  WORDS_RIGHT_UNDER,
} from './editor-lists';

/**
 * A list of one item.
 *
 * @param type - The kind of list.
 * @param joined - Whether it was read as another run of the list before it.
 * @returns The list, as the editor's JSON.
 */
const list = (type: string, joined = false) => ({
  type,
  ...(joined ? { attrs: { [JOINED]: true } } : {}),
  content: [{ type: 'listItem' }],
});

describe('withListsApart', () => {
  it('marks every other list in a run of lists of the same kind', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [list('bulletList'), list('bulletList'), list('bulletList')],
    });

    expect(marked.content?.map((block) => isListApart(block.attrs))).toEqual([false, true, false]);
  });

  it('joins a run read from the list before it, and writes the other kind of list apart', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [
        list('bulletList'),
        list('taskList', true),
        list('taskList'),
        list('bulletList'),
        list('taskList'),
        list('bulletList', true),
      ],
    });

    // The first two are one list, and so are the last two, with the other marker; the rest alternate.
    expect(marked.content?.map((block) => [block.type, isListApart(block.attrs)])).toEqual([
      ['bulletList', false],
      ['taskList', true],
      ['bulletList', false],
      ['bulletList', true],
    ]);
    expect(marked.content?.map((block) => block.content?.length)).toEqual([2, 1, 1, 2]);
  });

  it('joins many runs of one list in time with their number', () => {
    const runs = Array.from({ length: 100_000 }, (_, at) =>
      list(at % 2 === 0 ? 'bulletList' : 'taskList', at > 0),
    );

    const { result: marked, ms } = cpuTimeOf(() => withListsApart({ type: 'doc', content: runs }));

    // With the items so far copied for every run, it took many times as long.
    expect(ms).toBeLessThan(2000);
    expect(marked.content?.map((block) => block.content?.length)).toEqual([100_000]);
  });

  it('joins no run to a list it no longer follows', () => {
    const marked = withListsApart({
      type: 'doc',
      content: [
        list('bulletList'),
        { type: 'paragraph', content: [{ type: 'text', text: 'Call back' }] },
        list('taskList', true),
        list('orderedList'),
        list('bulletList', true),
      ],
    });

    expect(marked.content?.map((block) => [block.type, isListApart(block.attrs)])).toEqual([
      ['bulletList', false],
      ['paragraph', false],
      ['taskList', false],
      ['orderedList', false],
      ['bulletList', false],
    ]);
  });

  it.each([
    ['an empty paragraph', { type: 'paragraph' }],
    [
      'a paragraph of only line breaks and spaces',
      { type: 'paragraph', content: [{ type: 'hardBreak' }, { type: 'text', text: ' ' }] },
    ],
  ])(
    'leaves lists apart that %s stands between, which is written as blank lines',
    (_what, blank) => {
      const marked = withListsApart({
        type: 'doc',
        content: [list('orderedList'), blank, list('orderedList')],
      });

      expect(isListApart(marked.content?.[2]?.attrs)).toBe(false);
    },
  );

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
    // A no-break space would show readers an empty line above the heading.
    ['a heading', { type: 'heading', attrs: { level: 2 } }, '- \n  ## b', '-\n  ## b'],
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

  it('writes the marker alone for a nested item before a block that stays, in place of Tiptap’s no-break space', () => {
    // Its list is written after a blank line, where a marker alone starts it.
    expect(withItemsFirstLine('- &nbsp;\n  > b', item({ type: 'blockquote' }), true)).toBe(
      '-\n  > b',
    );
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

describe('withWordsRightUnder', () => {
  /** A paragraph with words, as the editor's JSON. */
  const words = { type: 'paragraph', content: [{ type: 'text', text: 'back' }] };

  /**
   * The names of an item's blocks to be written, the words the last.
   *
   * @param before - The block before the words.
   * @returns The names.
   */
  const namesOf = (before: JSONContent) =>
    withWordsRightUnder({ type: 'listItem', content: [words, before, words] }).content?.map(
      ({ type }) => type,
    );

  it.each([
    ['a rule', { type: 'horizontalRule' }],
    ['a heading', { type: 'heading', content: words.content }],
    ['code', { type: 'codeBlock' }],
    [
      'a quotation that ends in a heading',
      { type: 'blockquote', content: [words, { type: 'heading', content: words.content }] },
    ],
    [
      'a list whose last item ends in code',
      {
        type: 'bulletList',
        content: [{ type: 'listItem', content: [words, { type: 'codeBlock' }] }],
      },
    ],
  ])('has words written right under %s', (_what, before) => {
    expect(namesOf(before)).toEqual(['paragraph', before.type, WORDS_RIGHT_UNDER]);
  });

  it.each([
    ['other words', words],
    ['a quotation that ends in words', { type: 'blockquote', content: [words] }],
    ['a list', { type: 'bulletList', content: [{ type: 'listItem', content: [words] }] }],
    ['a table', { type: 'table' }],
  ])('keeps the blank line between %s and words', (_what, before) => {
    expect(namesOf(before)).toEqual(['paragraph', before.type, 'paragraph']);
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

describe('listAtTheStart', () => {
  it('finds the list a block starts with, through the quotations it starts with', () => {
    const numbered = { type: 'orderedList', attrs: { start: 2 } };
    const words = { type: 'paragraph' };

    expect(listAtTheStart(numbered)).toBe(numbered);
    expect(listAtTheStart({ type: 'blockquote', content: [numbered, words] })).toBe(numbered);
    expect(
      listAtTheStart({
        type: 'blockquote',
        content: [{ type: 'blockquote', content: [numbered] }],
      }),
    ).toBe(numbered);
    expect(listAtTheStart({ type: 'blockquote', content: [words, numbered] })).toBe(words);
    expect(listAtTheStart({ type: 'blockquote' })).toEqual({ type: 'blockquote' });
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
    ['two no-break spaces', [{ type: 'text', text: '\u00a0\u00a0' }], []],
    ['a no-break space in bold', [{ type: 'text', text: '\u00a0', marks: [{ type: 'bold' }] }], []],
    [
      'blank lines',
      [{ type: 'text', text: '\u00a0' }, { type: 'hardBreak' }, { type: 'text', text: '\u00a0' }],
      [{ type: 'hardBreak' }],
    ],
  ])('reads a first paragraph of %s as the paragraph without words', (_what, content, kept) => {
    expect(
      withNoWordsRead({ type: 'listItem', content: [{ type: 'paragraph', content }] }),
    ).toEqual({
      type: 'listItem',
      content: [{ type: 'paragraph', content: kept }],
    });
  });

  it.each([
    ['words', [{ type: 'text', text: 'One' }]],
    ['words after a no-break space', [{ type: 'text', text: '\u00a0One' }]],
    ['nothing', []],
  ])('leaves a first paragraph of %s as it is', (_what, content) => {
    const read = { type: 'listItem', content: [{ type: 'paragraph', content }] };

    expect(withNoWordsRead(read)).toBe(read);
  });
});
