/**
 * @file Tests for writing lists so the server doesn't read two as one,
 * items without words so they stay items, what marked trims off a list's
 * last item put back where the server keeps it, and an item's tabs read as
 * written.
 */
import type { JSONContent } from '@tiptap/react';
import { describe, expect, it, vi } from 'vitest';

import {
  isListApart,
  itemTextAsWritten,
  putBackTrimmed,
  type ReadBlock,
  startsAtOtherNumber,
  trimmedOffAList,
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

describe('trimmedOffAList', () => {
  it.each([
    ['a no-break space at the item’s end', '\u00a0\n\nTwo', '\u00a0'],
    ['a line of one under the item', '  \n  \u00a0\n\nTwo', '  \n  \u00a0'],
    ['a no-break space and spaces after it', '\u00a0  \nTwo', '\u00a0  '],
  ])('finds %s', (_what, src, trimmed) => {
    expect(trimmedOffAList(src)).toBe(trimmed);
  });

  it.each([
    ['blank lines only', '\n\nTwo'],
    ['a no-break space after a blank line, which the list ends before', '\n\n\u00a0\n\nTwo'],
    ['words', 'Two'],
  ])('finds nothing for %s', (_what, src) => {
    expect(trimmedOffAList(src)).toBeNull();
  });
});

describe('putBackTrimmed', () => {
  /**
   * Words as marked reads them, for the tests: one piece holding them.
   *
   * @param text - The words.
   * @returns Their pieces.
   */
  const words = (text: string): ReadBlock[] => [{ type: 'text', raw: text, text }];

  /**
   * Blocks as marked reads them, for the tests: one code block when the text
   * starts as one, else one block of words.
   *
   * @param text - The item's content.
   * @returns Its blocks.
   */
  const blocks = (text: string): ReadBlock[] => [
    text.startsWith('    ')
      ? { type: 'code', raw: text, text: text.slice(4) }
      : { type: 'text', raw: text, text, tokens: words(text) },
  ];

  /**
   * A list of one item, as marked read it.
   *
   * @param raw - The item as written.
   * @param content - The item's content, as marked read it.
   * @param itemBlocks - The item's blocks.
   * @returns The list.
   */
  const listOf = (raw: string, content: string, itemBlocks: ReadBlock[]): ReadBlock => ({
    type: 'list',
    raw,
    items: [{ type: 'list_item', raw, text: content, tokens: itemBlocks }],
  });

  it('puts the rest of the line, as written, and the lines under it back in the item’s words, read once', () => {
    const readList = listOf('- One', 'One', blocks('One'));
    const read = { words: vi.fn(words), blocks: vi.fn(blocks) };

    expect(putBackTrimmed(readList, '\u00a0\n  \u00a0\n\u00a0', read)).toBe(7);
    expect(readList.items?.[0]?.tokens?.[0]?.text).toBe('One\u00a0\n&#xa0;\n&#xa0;');
    expect(read.words).toHaveBeenCalledTimes(1);
    expect(read.blocks).not.toHaveBeenCalled();
    expect(readList.raw).toBe('- One\u00a0\n  \u00a0\n\u00a0');
  });

  it('puts them back in the words of a list inside the item', () => {
    const inner = listOf('- Two', 'Two', blocks('Two'));
    const readList = listOf('- One\n  - Two', 'One\n- Two', [...blocks('One'), inner]);

    putBackTrimmed(readList, '\n\u00a0', { words, blocks });

    expect(inner.items?.[0]?.tokens?.[0]?.text).toBe('Two\n&#xa0;');
  });

  it('puts only the rest of the line back in code, as written, and reads the item again', () => {
    const readList = listOf('-     code', '    code', blocks('    code'));

    expect(putBackTrimmed(readList, '\u00a0\n\u00a0', { words, blocks })).toBe(1);
    expect(readList.items?.[0]?.tokens?.[0]).toMatchObject({ type: 'code', text: 'code\u00a0' });
  });

  it('leaves lines under code to be read after the list', () => {
    const readList = listOf('-     code', '    code', blocks('    code'));

    expect(putBackTrimmed(readList, '\n\u00a0', { words, blocks })).toBe(0);
  });

  it('drops what was trimmed off words the editor reads as written, which make no paragraph', () => {
    const readList = listOf('- a', 'a', [
      { type: 'code', raw: '```\nx\n```', text: 'x' },
      { type: 'text', raw: 'b', text: 'b' },
    ]);

    expect(putBackTrimmed(readList, '\u00a0\n\u00a0', { words, blocks })).toBe(3);
    expect(readList.items?.[0]?.tokens?.[1]?.text).toBe('b');
    expect(readList.raw).toBe('- a');
  });

  it('takes what was trimmed off a task without putting it back', () => {
    const readList: ReadBlock = {
      type: 'list',
      raw: '- [x] One',
      items: [{ type: 'list_item', raw: '- [x] One', text: 'One', task: true, tokens: [] }],
    };

    expect(putBackTrimmed(readList, '\u00a0', { words, blocks })).toBe(1);
    expect(readList.raw).toBe('- [x] One');
  });
});

describe('itemTextAsWritten', () => {
  /**
   * A list item as marked read it, with its text as marked made it.
   *
   * @param raw - The item as written.
   * @param text - Its text, as marked made it.
   * @param task - Whether marked read a task.
   * @returns The item.
   */
  const itemOf = (raw: string, text: string, task = false): ReadBlock => ({
    type: 'list_item',
    raw,
    text,
    task,
  });

  it.each([
    ['between words', '- a\tb', 'a b', 'a\tb'],
    ['after a wider marker', '10. a\tb', 'a   b', 'a\tb'],
    ['on a later line', '- a\n  b\tc\n', 'a\nb   c', 'a\nb\tc'],
    ['in code under the item', '- a\n\n      x\ty\n', 'a\n\n    x   y', 'a\n\n    x\ty'],
    ['on a lazy line, as marked keeps it', '- a\nb\tc\n', 'a\nb\tc', null],
  ])('keeps a tab %s as written', (_what, raw, marked, written) => {
    expect(itemTextAsWritten(itemOf(raw, marked), false)).toBe(written);
  });

  it.each([
    ['after the marker', '-\ta', 'a'],
    ['indenting a later line', '- a\n\tb\n', 'a\n  b'],
    ['taken in part by the indentation', '-\t\tcode', '      code'],
  ])('leaves a tab %s as marked counts it', (_what, raw, marked) => {
    expect(itemTextAsWritten(itemOf(raw, marked), false)).toBeNull();
  });

  it('keeps a line marked takes for blank as marked keeps it, past the indentation', () => {
    expect(itemTextAsWritten(itemOf('- a\tb\n\u00a0\n  c\n', 'a b\n\nc'), false)).toBe('a\tb\n\nc');
  });

  it.each([
    ['an underline on a lazy line', '- a\n=\n', 'a\n\\='],
    [
      'dashes on a lazy line after a block of code',
      '- ```\n  x\n  ```\n  a\n--\n',
      '```\nx\n```\na\n\\--',
    ],
  ])('keeps %s words with a backslash', (_what, raw, written) => {
    expect(itemTextAsWritten(itemOf(raw, raw.slice(2)), false)).toBe(written);
  });

  it.each([
    ['in the item', '- a\n  =\n', 'a\n='],
    ['in a block of code on a lazy line', '- ```\n  x\n=\n', '```\nx\n='],
    ['in an inner item’s block of code on a lazy line', '- - ~~~\n    x\n--\n', '- ~~~\n  x\n--'],
  ])('leaves an underline %s as it is', (_what, raw, marked) => {
    expect(itemTextAsWritten(itemOf(raw, marked), false)).toBeNull();
  });

  it('trims the end of a list’s last item, as marked does', () => {
    expect(itemTextAsWritten(itemOf('- a\tb\t', 'a b'), true)).toBe('a\tb');
  });

  it.each([
    ['an item without a tab', itemOf('- a b', 'a b')],
    [
      'a task, whose box marked reads from the spaces after it',
      itemOf('1. [ ]\ta', '[ ]  a', true),
    ],
    ['an empty item a blank line ends', itemOf('-\t\n\t\n', '')],
  ])('leaves %s as marked read it', (_what, read) => {
    expect(itemTextAsWritten(read, false)).toBeNull();
  });
});
