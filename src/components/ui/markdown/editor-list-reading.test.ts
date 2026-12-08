/**
 * @file Tests for reading lists as the server does, from what marked read:
 * tasks by the server's rule, lazy lines, and the spaces and tabs marked
 * changes.
 */
import { describe, expect, it } from 'vitest';

import type { LazyBlock } from './editor-lazy-lines';
import {
  type ListItemRead,
  itemTextAsWritten,
  listAsTheServerReadsIt,
  listTakesUpTo,
  taskOf,
  withCharacterSpacesHidden,
  withItemsAsWritten,
  withLazyLinesJoined,
} from './editor-list-reading';

/**
 * Words, as marked reads them in a tight list item.
 *
 * @param text - The words.
 * @returns The block, with the array its pieces go into.
 */
const words = (text: string): LazyBlock => ({ type: 'text', raw: text, text, tokens: [] });

/**
 * A list item, as marked reads it.
 *
 * @param raw - It as written.
 * @param text - Its lines without its marker and indentation.
 * @param tokens - Its blocks.
 * @returns The item.
 */
const item = (raw: string, text: string, tokens: LazyBlock[]): ListItemRead<LazyBlock> => ({
  type: 'list_item',
  raw,
  text,
  tokens,
});

describe('taskOf', () => {
  it.each([
    ['a space and words', '[ ] Call', false, 'Call'],
    ['a tick', '[x] Call', true, 'Call'],
    ['a capital tick', '[X] Call', true, 'Call'],
    ['a tab in the box', '[\t] Call', false, 'Call'],
    ['words on the next line', '[x]\nCall', true, 'Call'],
    ['spaces, then words on the next line', '[ ]  \nCall', false, 'Call'],
  ])('reads a box with %s as a task', (_what, text, checked, read) => {
    const task = taskOf(item(`- ${text}`, text, [words(text)]));

    expect(task?.checked).toBe(checked);
    expect(task?.words).toBe(read);
  });

  it.each([
    ['nothing after it', '[x]'],
    ['only spaces after it', '[x]  '],
    ['a no-break space right after it', '[x]\u00a0Call'],
    ['a letter in it', '[o] Call'],
  ])('reads a box with %s as words', (_what, text) => {
    expect(taskOf(item(`- ${text}`, text, [words(text)]))).toBeNull();
  });

  it('reads a box on the line after the marker and spaces as words', () => {
    const blocks = [{ type: 'space', raw: '\n' }, words('[x] Call')];

    expect(taskOf(item('- \n  [x] Call', ' \n[x] Call', blocks))).toBeNull();
    expect(taskOf(item('-\t\n  [x] Call', '\t\n[x] Call', blocks))).toBeNull();
  });

  it('reads a box indented further than the item’s content on the line after the marker as words', () => {
    // Its words are read without the space before them, so the item's lines tell.
    expect(taskOf(item('-\n   [x] Call', '\n [x] Call', [words('[x] Call')]))).toBeNull();
  });

  it('takes the line end after a box and the next line’s indentation off a task’s words', () => {
    expect(
      taskOf(item('- [ ]\n        back', '[ ]\n      back', [words('[ ]\n      back')])),
    ).toMatchObject({ words: 'back' });
  });

  it('looks past the empty lines marked reads first, but not past code', () => {
    expect(
      taskOf(
        item('-\n  [ ] Call', '\n[ ] Call', [{ type: 'space', raw: '\n' }, words('[ ] Call')]),
      ),
    ).not.toBeNull();
    expect(
      taskOf(item('-     [x] a', '    [x] a', [{ type: 'code', raw: '    [x] a', text: '[x] a' }])),
    ).toBeNull();
  });
});

describe('listAsTheServerReadsIt', () => {
  it('hands a bullet list with a task over as a list of tasks, taking the box off its queued words', () => {
    const task = words('[x] Call');
    const queued = [{ src: '[x] Call', tokens: task.tokens }];
    const list = {
      type: 'list',
      raw: '- [x] Call\n- back',
      ordered: false,
      items: [item('- [x] Call\n', '[x] Call', [task]), item('- back', 'back', [words('back')])],
    };

    const read = listAsTheServerReadsIt(list, () => queued);

    expect(read.type).toBe('taskList');
    expect(read.items.map(({ type }) => type)).toEqual(['taskItem', 'list_item']);
    expect(read.items[0]).toMatchObject({ checked: true, text: 'Call', nestedTokens: [] });
    expect(queued[0]?.src).toBe('Call');
  });

  it('hands a list with a box Tiptap would take for a task over as a list of tasks, without tasks', () => {
    const list = {
      type: 'list',
      raw: '- [x] \n- back',
      ordered: false,
      items: [item('- [x] \n', '[x]', [words('[x]')]), item('- back', 'back', [words('back')])],
    };

    const read = listAsTheServerReadsIt(list, () => []);

    expect(read.type).toBe('taskList');
    expect(read.items.map(({ type }) => type)).toEqual(['list_item', 'list_item']);
  });

  it('leaves a numbered list’s boxes as words, and a list without boxes as it is', () => {
    const numbered = {
      type: 'list',
      raw: '1. [ ] Call',
      ordered: true,
      items: [item('1. [ ] Call', '[ ] Call', [words('[ ] Call')])],
    };
    const bullets = {
      ...numbered,
      ordered: false,
      raw: '- Call',
      items: [item('- Call', 'Call', [words('Call')])],
    };

    expect(listAsTheServerReadsIt(numbered, () => [])).toBe(numbered);
    expect(listAsTheServerReadsIt(bullets, () => [])).toBe(bullets);
  });
});

describe('listTakesUpTo', () => {
  it.each([
    ['a lazy line under words', '- Call\nback\n- Close'],
    ['items and their indented lines', '1. Call\n   back\n\n   Close\n2. Done'],
  ])('lets a list take all it would for %s', (_what, src) => {
    expect(listTakesUpTo(src).end).toBe(src.length);
  });

  it.each([
    ['a heading', '- Call\n# Steps\nback', '- Call\n'],
    ['an empty line', '- # Steps\n\nback', '- # Steps\n\n'],
    ['another kind of item', '- # Steps\n* back', '- # Steps\n'],
  ])('ends a list where marked’s own reader does, at %s', (_what, src, taken) => {
    expect(listTakesUpTo(src).end).toBe(taken.length);
  });

  it.each([
    ['a heading in a quotation', '- > # Steps\nback', '- > # Steps\n'],
    ['an indented heading', '- [ ] Call\n    # Steps\nback', '- [ ] Call\n    # Steps\n'],
    ['an empty item inside', '- -\n--', '- -\n'],
    ['a table', '- | x |\n  | - |\nback', '- | x |\n  | - |\n'],
    ['a later item’s heading', '- Call\n- > # Steps\nback', '- Call\n- > # Steps\n'],
  ])('ends a list before a lazy line under %s', (_what, src, taken) => {
    expect(listTakesUpTo(src).end).toBe(taken.length);
  });

  it('ends a list at a line of only a no-break space after an empty one, where marked goes on', () => {
    expect(listTakesUpTo('- Call\n\n\u00a0\n- back').end).toBe('- Call\n\n'.length);
  });

  it('notes where each lazy line a list takes starts', () => {
    expect(listTakesUpTo('- Call\nback\n  - Close\nnow').lazyLines).toEqual([7, 22]);
    expect(listTakesUpTo('- Call\nback\n10. x').lazyLines).toEqual([7]);
    expect(listTakesUpTo('1.    Call\nback').lazyLines).toEqual([11]);
  });

  it.each([
    ['a rule of dashes that starts like an item', '- --\nback', []],
    ['a link’s definition', '- [x]: https://adiutor.dev\nback', []],
    ['a link’s definition on an indented line', '- Call\n\n  [x]: https://adiutor.dev\nback', []],
    ['a link’s definition, its address on the next line', '- [x]:\nhttps://adiutor.dev\nback', []],
    ['a link’s definition whose name goes over two lines', '- [x\ny]: /a\nback', [5]],
    ['an item after a link’s definition', '- [x]: /a\n- Call\nback', [17]],
    ['words after a link’s definition and an empty line', '- [x]: /a\n\n  Call\nback', [18]],
    ['words with a mark like a definition’s', '- Call a[0]: 1\nback', [15]],
    ['an escaped mark like a definition’s', '- \\[x\\]: /a\nback', [12]],
  ])('keeps the lazy lines it must on lines of their own under %s', (_what, src, joined) => {
    const { lazyLines, lazyApart } = listTakesUpTo(src);

    expect(lazyLines.filter((at) => !lazyApart.has(at))).toEqual(joined);
  });

  it('takes a line of only a no-break space for a line of words, also at the list’s end', () => {
    expect(listTakesUpTo('- Call\nback\n\u00a0\n\u00a0').lazyLines).toEqual([7, 12, 14]);
    expect(listTakesUpTo('2. Call\n\u00a0\n- back').lazyLines).toEqual([8]);
    expect(listTakesUpTo('- Call\n\u00a0\nback').lazyLines).toEqual([7, 9]);
  });

  it.each([
    ['after a link’s definition', '- [x]: /a\nback', [10], [10]],
    ['above a row of dashes of the item’s own', '- Call\n| x |\n  | - |', [7], [7]],
    ['above a row of dashes of a nested item’s', '- - Call\nb\n| x |\n    | - |', [9, 11], [11]],
    ['above words of the item’s own', '- Call\n| x |\n  back', [7], []],
    ['above a row of dashes that’s a lazy line too', '- Call\n| x |\n| - |', [7, 13], []],
  ])('tells a lazy line %s from the others', (_what, src, lazyLines, apart) => {
    const extent = listTakesUpTo(src);

    expect(extent.lazyLines).toEqual(lazyLines);
    expect([...extent.lazyApart]).toEqual(apart);
  });

  it('counts a tab of a later line up to its next stop, as CommonMark does, to tell what the item ends in', () => {
    // The tab after the number is two columns here: "back" is words, not code.
    const src = '2. - Call\n   2) \tback\nnow';

    expect(listTakesUpTo(src).end).toBe(src.length);
  });

  it('reads a list from 2 at the start of one that breaks into words as words, which a lazy line goes on in', () => {
    const src = '- 2. # Steps\nback';

    expect(listTakesUpTo(src, true).end).toBe(src.length);
    expect(listTakesUpTo(src).end).toBe('- 2. # Steps\n'.length);
  });
});

describe('withLazyLinesJoined', () => {
  it.each([
    ['under a line indented as code', '- Call\n      back\nnow', '- Call\n      back\0now'],
    ['of equals signs', '- Call\n===', '- Call\0==='],
    ['of a table’s dashes', '- Call\n| x |\n| - |', '- Call\0| x |\0| - |'],
    ['with spaces before it', '1.  Call\n  back', '1.  Call\0\x01\x01back'],
    ['with a tab before it', '10.   Call\n\tback', '10.   Call\0\x02back'],
  ])('joins a lazy line %s to the line above, keeping the text’s length', (_what, src, text) => {
    const { end, lazyLines } = listTakesUpTo(src);

    expect(withLazyLinesJoined(src, end, lazyLines)).toBe(text);
    expect(text).toHaveLength(src.length);
  });

  it('writes the text only up to the list’s end', () => {
    const src = '- > # Call\nback\n- Close\nnow';

    const { end, lazyLines } = listTakesUpTo(src);

    expect(withLazyLinesJoined(src, end, lazyLines)).toBe('- > # Call\n');
  });
});

describe('withCharacterSpacesHidden', () => {
  it('hides a no-break space, which marked takes for a blank one, keeping the text’s length', () => {
    const hidden = withCharacterSpacesHidden('- Call\u00a0\n\u2003\n\tback ');

    expect(hidden).toHaveLength('- Call\u00a0\n\u2003\n\tback '.length);
    expect(hidden).not.toMatch(/[\u00a0\u2003]/);
    expect(hidden.split('\n').map((line) => line.trim() === '')).toEqual([false, false, false]);
    expect(hidden).toMatch(/\n\tback $/);
  });
});

describe('itemTextAsWritten', () => {
  it.each([
    ['between words', '- a\tb', 'a\tb'],
    ['after a wider marker', '10. a\tb', 'a\tb'],
    ['on a later line', '- a\n  b\tc\n', 'a\nb\tc'],
    ['in code under the item', '- a\n\n      x\ty\n', 'a\n\n    x\ty'],
    ['at the item’s end', '- a\tb\t', 'a\tb\t'],
    ['in fenced code, after what looks like a marker', '- ```\n  -\tx\n  ```\n', '```\n-\tx\n```'],
    [
      'in code under the item, after what looks like a marker',
      '- a\n\n      -\tx',
      'a\n\n    -\tx',
    ],
    ['after a number that’s more of the words above', '- a\n  2.\tb', 'a\n2.\tb'],
    ['in a rule', '- -\t-\t-', '-\t-\t-'],
  ])('keeps a tab %s as written', (_what, raw, text) => {
    expect(itemTextAsWritten(raw)).toBe(text);
  });

  it.each([
    ['after the marker', '-\ta', 'a'],
    ['indenting a later line', '- a\n\tb\n', 'a\n  b'],
    ['taken in part by the indentation', '-\t\tcode', '      code'],
    ['after a nested item’s marker', '- -\ta\tb', '- a\tb'],
    ['after a nested item’s marker on a later line', '2. - a\n   2) \tb\tc', '- a\n2)   b\tc'],
    ['after a quotation’s mark on a later line', '2. > a\n    >\tb', '> a\n >   b'],
    ['between the marks of a quotation and an item', '- >\t-\ta', '> -   a'],
  ])('counts a tab %s to the next stop of four columns', (_what, raw, text) => {
    expect(itemTextAsWritten(raw)).toBe(text);
  });

  it('ends code at a fence after a tab of two columns, and not after a tab left in what it’s in', () => {
    expect(itemTextAsWritten('- ```\n  \t```\n  x')).toBe('```\n  ```\nx');
    expect(itemTextAsWritten('- ```\n  \t```\n  x', false, true)).toBe('```\n\t```\nx');
  });

  it('keeps a tab after a marker that starts no list where the item breaks into words', () => {
    expect(itemTextAsWritten('- 2.\ta')).toBe('2.    a');
    expect(itemTextAsWritten('- 2.\ta', true)).toBe('2.\ta');
  });

  it.each([
    ['at its end', '- a\u00a0\n', 'a\u00a0'],
    ['as its words', '1.\t\u00a0', '\u00a0'],
    ['as a later line', '- a\tb\n  \u00a0\n  c\n', 'a\tb\n\u00a0\nc'],
  ])('keeps a no-break space %s', (_what, raw, text) => {
    expect(itemTextAsWritten(raw)).toBe(text);
  });

  it.each([
    ['an underline', '- [x]: /a\n  b\n===\n', '[x]: /a\nb\n\\==='],
    ['a quotation’s mark', '- [x]: /a\n  b\n> c\n', '[x]: /a\nb\n\\> c'],
    ['words', '- [x]: /a\n  b\nc\td\n', '[x]: /a\nb\nc\td'],
  ])('keeps %s on a lazy line of its own words', (_what, raw, text) => {
    expect(itemTextAsWritten(raw)).toBe(text);
  });

  it('reads nothing from an empty item a blank line ends', () => {
    expect(itemTextAsWritten('-\t\n\t\n')).toBe('');
  });
});

describe('withItemsAsWritten', () => {
  it('gives each item its lines as written, and its own text only where marked’s differs', () => {
    const text = '- a\u00a0\n- b c\n- d\te';
    const list = {
      type: 'list',
      raw: text,
      ordered: false,
      items: [
        item('- a?\n', 'a?', []),
        item('- b c\n', 'as marked has it', []),
        item('- d e', 'd e', []),
      ],
    };

    withItemsAsWritten(list, text, false, false, false);

    expect(list.items.map(({ raw }) => raw)).toEqual(['- a\u00a0\n', '- b c\n', '- d\te']);
    expect(list.items.map((read) => read.text)).toEqual(['a\u00a0', 'as marked has it', 'd\te']);
  });

  it('reads every item’s lines where a lazy line stays on a line of its own', () => {
    const text = '- [x]: /a\n===';
    const list = {
      type: 'list',
      raw: text,
      ordered: false,
      items: [item(text, '[x]: /a\n===', [])],
    };

    withItemsAsWritten(list, text, true, false, false);

    expect(list.items[0]?.text).toBe('[x]: /a\n\\===');
  });

  it('takes only the list’s first item to start where the list breaks into words', () => {
    const text = '- 2.\ta\n- 2.\tb';
    const list = {
      type: 'list',
      raw: text,
      ordered: false,
      items: [item('- 2.\ta\n', '2.  a', []), item('- 2.\tb', '2.  b', [])],
    };

    withItemsAsWritten(list, text, false, true, false);

    expect(list.items.map((read) => read.text)).toEqual(['2.\ta', '2.    b']);
  });
});
