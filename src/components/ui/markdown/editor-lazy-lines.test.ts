/**
 * @file Tests for lazy lines: whether a block's content ends in words a lazy
 * line may go on in, which lines go on in words, and how lazy lines are
 * handed to marked (joined to the line above, or as words that start no
 * block) and put on lines of their own again.
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import {
  asLazyWords,
  definitionsIn,
  isLazyLine,
  joinedLazyLine,
  putLazyLinesApart,
  withLazyLinesApart,
  withTabsAsSpaces,
  wordsAtTheEnd,
} from './editor-lazy-lines';

/**
 * Whether a block's content ends in words, line by line.
 *
 * @param lines - The content's lines.
 * @returns Whether it does.
 */
function endsInWords(...lines: string[]): boolean {
  const content = wordsAtTheEnd();
  lines.forEach((line) => content.push(line));
  return content.endsInWords();
}

describe('wordsAtTheEnd', () => {
  it.each([
    ['words', ['Call back']],
    ['words in a list item', ['- Call back']],
    ['words in a quotation in a list item', ['- > Call back']],
    ['words after a heading', ['# Steps', 'Call back']],
    ['words indented four columns under words', ['Call', '    back']],
    ['a line of only an equals sign', ['=']],
    ['code closed, then words', ['```', 'code', '```', 'Call back']],
    ['words after an empty line in a list item, indented there', ['- Call', '', '    back']],
    ['words after an empty line in a numbered item', ['10. Call', '', '     back']],
    ['words after an empty line in a nested item', ['- Call', '  - back', '', '      Close']],
    [
      'words in an item of a quotation in an item, after an empty line',
      ['- > - Call', '  >', '  >     back'],
    ],
    ['a number under words, which is more of them', ['- Call', '  2. back']],
    ['a 01 and a heading under words, which is more of them', ['- Call', '  01. # Steps']],
    ['fewer cells of dashes than in the row above', ['x | y', '| - |']],
    ['more cells of dashes than in the row above', ['x \\| y', '| - | - |']],
    ['a row of dashes under a row indented as code', ['Call', '    x | y', '| - | - |']],
    [
      'words under a heading underlined with dashes, its words with a mark',
      ['x | y', '---', 'Call'],
    ],
    ['words under a heading under a table', ['| x |', '| - |', '# Steps', 'Call']],
    ['words under a rule under a table', ['| x |', '| - |', '***', 'Call']],
    ['words under code under a table', ['| x |', '| - |', '    code', 'Call']],
    ['words under fenced code under a table', ['| x |', '| - |', '```', '```', 'Call']],
  ])('finds words at the end of %s', (_what, lines) => {
    expect(endsInWords(...lines)).toBe(true);
  });

  it.each([
    ['nothing', []],
    ['an empty line', ['Call', '']],
    ['a heading', ['# Steps']],
    ['a heading in a quotation in a list item', ['- > # Steps']],
    ['an underlined heading', ['Steps', '===']],
    ['a heading underlined with dashes', ['Steps', '--']],
    ['a rule that starts like a list item', ['- - -']],
    ['an empty list item', ['-']],
    ['code in a list item', ['-     code']],
    ['indented code', ['', '    code']],
    ['open code', ['```', 'Call back']],
    ['a table', ['| x |', '| - |']],
    ['a table’s row of cells', ['| x |', '| - |', '| y |']],
    ['a table of one cell without a mark in its first row', ['x', '| - |']],
    ['a table with only a colon among its dashes', ['x', ':-']],
    ['a table with an escaped mark and an empty cell', ['x \\| y || z', ':- | - | -']],
    ['code after an empty line in a list item', ['- Call', '', '      code']],
    ['code after an empty line in a quotation in a list item', ['- > Call', '  >', '  >     code']],
    ['a heading in a list item', ['- Call', '  # Steps']],
    ['a list item a line outside it ended', ['- Call', '# Steps']],
  ])('finds no words at the end of %s', (_what, lines) => {
    expect(endsInWords(...lines)).toBe(false);
  });
});

describe('wordsAtTheEnd where a block breaks into words', () => {
  /**
   * Whether a block that breaks into words above it ends in words itself.
   *
   * @param lines - The content's lines.
   * @returns Whether it does.
   */
  const endsInWordsBreakingIn = (...lines: string[]) => {
    const content = wordsAtTheEnd(true);
    lines.forEach((line) => content.push(line));
    return content.endsInWords();
  };

  it('starts no list from another number than 1, nor an empty one, on its first line', () => {
    expect(endsInWordsBreakingIn('2. # Steps')).toBe(true);
    expect(endsInWordsBreakingIn('-')).toBe(true);
    expect(endsInWordsBreakingIn('- > 2. # Steps')).toBe(true);
    expect(endsInWordsBreakingIn('1. # Steps')).toBe(false);
  });

  it('starts any list on a later line that breaks into nothing', () => {
    expect(endsInWordsBreakingIn('# Call', '2. # Steps')).toBe(false);
  });

  it('starts no such list in an item that breaks into the words above it, to the line’s end', () => {
    expect(endsInWords('Call', '- 2. # Steps')).toBe(true);
    expect(endsInWords('# Call', '- 2. # Steps')).toBe(false);
  });
});

describe('wordsAtTheEnd telling what a line is', () => {
  /**
   * What each line of a block's content is.
   *
   * @param lines - The content's lines.
   * @returns What each is.
   */
  const told = (...lines: string[]) => {
    const content = wordsAtTheEnd();
    return lines.map((line) => content.push(line));
  };

  it('tells the row of dashes that makes a table of the line above it, not a table’s other rows', () => {
    expect(told('> | x |', '> | - |', '> | - |')).toEqual(['other', 'table', 'other']);
  });

  it('tells such a row under a lazy line of the words above it', () => {
    const content = wordsAtTheEnd();
    content.push('- Call');
    content.goOnLazily('| x |');

    expect(content.push('  | - |')).toBe('table');
  });

  it.each([
    ['the marks of a quotation and an item it starts', ['>  10. Call'], '>  10. '],
    ['the mark of a quotation it goes on in', ['- > Call', '  > back'], '  > '],
    ['the indentation of an item it goes on in', ['- Call', '  back'], '  '],
    ['no number that’s more of the words above', ['Call', '2. back'], ''],
    ['no dash of a rule', ['- - -'], ''],
    ['four spaces that make it code', ['      - code'], '    '],
    ['a marker and four spaces that make its words code', ['-        code'], '-     '],
    ['the indentation of the item its fenced code is in', ['- ```', '      code'], '  '],
    ['all the spaces before a lazy line', ['1234567. Call', '        back'], '        '],
    ['all of an empty line', ['- ```', '        '], '        '],
  ])('counts %s', (_what, lines, counted) => {
    const content = wordsAtTheEnd();
    lines.forEach((line) => content.push(line));

    expect((lines.at(-1) ?? '').slice(0, content.counted())).toBe(counted);
  });

  it('counts from the line’s start, also where its content starts further on', () => {
    const content = wordsAtTheEnd();
    content.push('  - Call', 2);

    expect(content.counted()).toBe('  - '.length);
  });
});

describe('withTabsAsSpaces', () => {
  it('writes each tab as the spaces up to its next stop of four columns', () => {
    expect(withTabsAsSpaces('a\tb\t\tc').spaced).toBe('a   b       c');
    expect(withTabsAsSpaces('\ta', 2).spaced).toBe('  a');
  });

  it('hands the line on with its tabs as spaces up to a place, and as written after it', () => {
    const line = withTabsAsSpaces('>\t-\tx\ty');

    expect(line.written(2, 8)).toBe('  -   x\ty');
    expect(line.written(2, 2)).toBe('  -\tx\ty');
    expect(line.written(0, 0)).toBe('>\t-\tx\ty');
  });

  it('hands on a line without tabs as it is', () => {
    expect(withTabsAsSpaces('> - x').written(2, 4)).toBe('- x');
  });

  it('counts a tab left in an item’s or a quotation’s content as four columns, wherever it stands', () => {
    const line = withTabsAsSpaces('> \tx', 0, true);

    expect(line.spaced).toBe('>     x');
    expect(line.written(2, 6)).toBe('    x');
    expect(line.written(2, 2)).toBe('\tx');
  });
});

describe('wordsAtTheEnd with lazy lines', () => {
  it('keeps the words a lazy line goes on in, and the blocks they are in', () => {
    const content = wordsAtTheEnd();
    content.push('- Call');
    content.goOnLazily('back');

    expect(content.endsInWords()).toBe(true);
    // Still in the item: indented as far as it, a line is the item's.
    content.push('');
    content.push('    Close');
    expect(content.endsInWords()).toBe(true);
  });
});

describe('wordsAtTheEnd with a long line', () => {
  it('looks through a dash and a long run of spaces under a row of cells once', () => {
    const { result: ends, ms } = cpuTimeOf(() => endsInWords('x | y', `:-${' '.repeat(100_000)}x`));
    expect(ends).toBe(true);
    // Far more than this takes; looking again from each space would take many seconds.
    expect(ms).toBeLessThan(1000);
  });
});

describe('asLazyWords', () => {
  it.each([
    ['words', 'Call back', 'Call back'],
    ['indented words', '    Call back', 'Call back'],
    ['a quotation’s mark', '    > Call', '\\> Call'],
    ['a heading’s marks', '    # Steps', '\\# Steps'],
    ['a bullet', '    - Call', '\\- Call'],
    ['a number', '    2. Call', '2\\. Call'],
    ['an underline', '===', '\\==='],
    ['dashes', '--', '\\--'],
    ['a row of dashes', '| - |', '\\| - |'],
    ['a row of dashes of two cells', ':-: | --', '\\:-: | --'],
    ['a fence', '    ```', '\\```'],
    ['emphasis', '*Call* back', '*Call* back'],
    ['a link', '[Call](https://adiutor.dev)', '[Call](https://adiutor.dev)'],
  ])('hands over %s as words that start no block', (_what, line, words) => {
    expect(asLazyWords(line)).toBe(words);
  });
});

describe('isLazyLine', () => {
  it.each([
    'back',
    '  back',
    '    back',
    '\tback',
    '| x |',
    '2.back',
    '-back',
    '    > back',
    '<p>',
    '```a`b',
    '\u00a0',
  ])('lets "%s" go on as words', (line) => {
    expect(isLazyLine(line)).toBe(true);
  });

  it.each([
    '',
    '   ',
    '> back',
    '- back',
    '-',
    '* back',
    '+\tback',
    '2. back',
    '0. back',
    '10) back',
    '1.',
    '# Steps',
    '***',
    '```',
    '~~~',
  ])('ends a quotation at "%s"', (line) => {
    expect(isLazyLine(line)).toBe(false);
  });
});

describe('joinedLazyLine', () => {
  it('joins a line to the one above, as long as it was, without a space or a tab at its start', () => {
    const line = joinedLazyLine(' \t# back here');

    expect(line).toHaveLength('\n \t# back here'.length);
    expect(line).toMatch(/^[^\s#]+# back here$/);
    expect(withLazyLinesApart(`Call${line}`)).toBe('Call\n \t# back here');
  });
});

describe('withLazyLinesApart', () => {
  it('leaves a text without lazy lines as it is', () => {
    const text = 'Call\n  back';

    expect(withLazyLinesApart(text)).toBe(text);
  });
});

describe('definitionsIn', () => {
  /**
   * Whether lines may hold a link's definition.
   *
   * @param lines - The lines.
   * @returns Whether they may.
   */
  const mayHold = (...lines: string[]) => {
    const definitions = definitionsIn();
    lines.forEach((line) => definitions.push(line));
    return definitions.mayHold();
  };

  it.each([
    ['one', ['[x]: /a']],
    ['one in a list item in a quotation', ['> - [x]: /a']],
    ['one whose name goes over lines', ['[x', 'y]: /a']],
  ])('tells %s', (_what, lines) => {
    expect(mayHold(...lines)).toBe(true);
  });

  it.each([
    ['words', ['Call back']],
    ['one before an empty line', ['[x]: /a', '', 'Call']],
    ['a mark like one’s in words', ['Call a[0]: 1']],
    ['an escaped one', ['\\[x\\]: /a']],
  ])('tells none in %s', (_what, lines) => {
    expect(mayHold(...lines)).toBe(false);
  });
});

describe('putLazyLinesApart', () => {
  it('puts the lazy lines apart in the queued texts and the blocks, but not in a list or quotation, which did', () => {
    const line = joinedLazyLine('back');
    const words = { type: 'text', raw: `Call${line}`, text: `Call${line}`, tokens: [] };
    const list = { type: 'list', raw: `- Close${line}`, text: `Close${line}` };
    const quotation = { type: 'blockquote', raw: `> Close${line}`, text: `Close${line}` };
    const queued = [{ src: `Call${line}`, tokens: words.tokens }];

    putLazyLinesApart([words, list, quotation], queued);

    expect(queued[0]?.src).toBe('Call\nback');
    expect(words).toMatchObject({ raw: 'Call\nback', text: 'Call\nback' });
    expect(list.text).toBe(`Close${line}`);
    expect(quotation.text).toBe(`Close${line}`);
  });
});
