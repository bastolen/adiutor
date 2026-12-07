/**
 * @file Tests for writing a paragraph's lines so they stay text and one
 * paragraph: their starts (the spaces they start with kept), the lines hard
 * breaks leave empty, and their ends; the later lines of a paragraph in an
 * item nested deep, without the item's indentation; and a heading's end.
 */
import { describe, expect, it } from 'vitest';

import {
  LAZY_LINE_END,
  withHeadingEndAsText,
  headingWordsSpan,
  withHeadingWordsTrimmed,
  withLaterLinesLazy,
  withLazyLineEnds,
  withLineEndsTrimmed,
  withLineStartsEscaped,
  withoutSpaceAtTheEnd,
} from './editor-line-starts';

describe('withLineStartsEscaped', () => {
  it.each([
    ['a heading', '# Heading', '\\# Heading'],
    ['a heading of six', '###### Heading', '\\###### Heading'],
    ['a heading with nothing after it', '#', '\\#'],
    ['a list', '- item', '\\- item'],
    ['a list with a plus', '+ item', '\\+ item'],
    ['an ordered list', '1. item', '1\\. item'],
    ['an ordered list with a bracket', '12) item', '12\\) item'],
    ['a rule', '---', '\\---'],
    ['code', '    code', '&#x20;   code'],
    ['code after a tab', '\tcode', '&#x9;code'],
    ['a rule with spaces in it', '-- -', '\\-- -'],
    ['a heading after a few spaces', ' # Heading', '&#x20;# Heading'],
    ['a list after a few spaces', '   1. item', '&#x20;  1. item'],
    ['a table row', '--- | ---', '\\--- | ---'],
    ['a table row with colons', ':-- | --:', '\\:-- | --:'],
    ['a table row with only a column', '|-|', '\\|-|'],
  ])('keeps %s as text', (_what, line, written) => {
    expect(withLineStartsEscaped(line)).toBe(written);
  });

  it('keeps every line after a hard break as text too', () => {
    expect(withLineStartsEscaped('Note  \n# Heading  \n===  \n2. item')).toBe(
      'Note  \n\\# Heading  \n\\===  \n2\\. item',
    );
  });

  it.each([
    ['a space', ' indented', '&#x20;indented'],
    ['three spaces', '   three', '&#x20;  three'],
    ['a tab', '\tindented', '&#x9;indented'],
    ['a space and a tab', ' \tindented', '&#x20;\tindented'],
  ])('keeps %s at the start of a line, which Markdown drops', (_what, line, written) => {
    expect(withLineStartsEscaped(line)).toBe(written);
  });

  it('keeps the spaces at the start of every line after a hard break', () => {
    expect(withLineStartsEscaped('Note  \n    more  \n\tand  \n more')).toBe(
      'Note  \n&#x20;   more  \n&#x9;and  \n&#x20;more',
    );
  });

  it('keeps a no-break space at the start of a table’s cell, which the editor’s reader trims there', () => {
    expect(withLineStartsEscaped('\u00a0One', true)).toBe('&#xa0;One');
    expect(withLineStartsEscaped('  One', true)).toBe('&#x20; One');
    expect(withLineStartsEscaped('\u00a0# One')).toBe('\u00a0\\# One');
  });

  it('writes a no-break space that ends a paragraph as a reference, which a list’s end keeps', () => {
    expect(withLineStartsEscaped('One\u00a0')).toBe('One&#xa0;');
    expect(withLineStartsEscaped('One  \n\u00a0')).toBe('One  \n&#xa0;');
    expect(withLineStartsEscaped('One\u00a0two')).toBe('One\u00a0two');
  });

  it('keeps a no-break space after an address at the end, which a reference would join', () => {
    expect(withLineStartsEscaped('See www.adiutor.dev\u00a0')).toBe('See www.adiutor.dev\u00a0');
    expect(withLineStartsEscaped('See www.adiutor.dev\u00a0\u00a0')).toBe(
      'See www.adiutor.dev\u00a0&#xa0;',
    );
  });

  it('keeps a start after a no-break space as text, which Tiptap reads in an ordered list as indentation', () => {
    expect(withLineStartsEscaped('a  \n\u00a0# x')).toBe('a  \n\u00a0\\# x');
  });

  it('keeps a start after spaces or a tab on a later line as text, by the reference before it', () => {
    expect(withLineStartsEscaped('a  \n\t# x  \n  - y  \n    -- -')).toBe(
      'a  \n&#x9;# x  \n&#x20; - y  \n&#x20;   -- -',
    );
  });

  it.each([
    ['a hash tag', '#tag and more'],
    ['seven hashes', '####### not a heading'],
    ['a sum', '5-3 = 2'],
    ['a temperature', '-5 °C outside'],
    ['a date', '2024.12.01 was a Tuesday'],
    ['a number too long for a list', '1234567890. is long'],
    ['a language', 'C# and F#'],
    ['a no-break space', '\u00a0three'],
  ])('leaves %s as it is', (_what, line) => {
    expect(withLineStartsEscaped(line)).toBe(line);
  });
});

describe('withLineStartsEscaped and the lines hard breaks leave empty', () => {
  it.each([
    ['two hard breaks in a row', 'One  \n  \nTwo', 'One  \n\\\nTwo'],
    ['three in a row', 'One  \n  \n  \nTwo', 'One  \n\\\n\\\nTwo'],
    ['one at the start', '  \nOne', '\\\nOne'],
    ['a line of spaces and a tab', 'One  \n \t  \nTwo', 'One  \n\\\nTwo'],
  ])('writes the empty line of %s as a backslash', (_what, paragraph, written) => {
    expect(withLineStartsEscaped(paragraph)).toBe(written);
  });

  it('keeps a line of a no-break space, which is a word', () => {
    expect(withLineStartsEscaped('One  \n\u00a0  \nTwo')).toBe('One  \n\u00a0  \nTwo');
  });
});

describe('withoutSpaceAtTheEnd', () => {
  it.each([
    ['spaces and tabs', 'One \t ', 'One'],
    ['nothing to take', 'One', 'One'],
    ['only spaces', ' \t', ''],
    ['a no-break space, which is a word', 'One\u00a0 ', 'One\u00a0'],
    ['spaces inside, which stay', 'One  two ', 'One  two'],
  ])('takes %s off the end', (_what, text, kept) => {
    expect(withoutSpaceAtTheEnd(text)).toBe(kept);
  });
});

describe('withLineEndsTrimmed', () => {
  /** A line break. */
  const BREAK = { type: 'hardBreak' };
  /** Bold. */
  const BOLD = [{ type: 'bold' }];

  it('takes the spaces before a hard break out of the words, in bold too', () => {
    expect(
      withLineEndsTrimmed([
        { type: 'text', text: 'three \t', marks: BOLD },
        { ...BREAK, marks: BOLD },
        { type: 'text', text: 'two', marks: BOLD },
      ]),
    ).toEqual([
      { type: 'text', text: 'three', marks: BOLD },
      { ...BREAK, marks: BOLD },
      { type: 'text', text: 'two', marks: BOLD },
    ]);
  });

  it('takes the spaces before a hard break off as many texts as hold them', () => {
    expect(
      withLineEndsTrimmed([
        { type: 'text', text: '#tag ', marks: BOLD },
        { type: 'text', text: ' ' },
        BREAK,
        { type: 'text', text: 'two' },
      ]),
    ).toEqual([{ type: 'text', text: '#tag', marks: BOLD }, BREAK, { type: 'text', text: 'two' }]);
  });

  it('drops words of only spaces between hard breaks', () => {
    expect(
      withLineEndsTrimmed([
        { type: 'text', text: 'One' },
        BREAK,
        { type: 'text', text: ' ' },
        BREAK,
        { type: 'text', text: 'Two' },
      ]),
    ).toEqual([{ type: 'text', text: 'One' }, BREAK, BREAK, { type: 'text', text: 'Two' }]);
  });

  it('drops the hard breaks and spaces at the end', () => {
    expect(
      withLineEndsTrimmed([
        { type: 'text', text: 'One' },
        BREAK,
        BREAK,
        { type: 'text', text: ' \t' },
      ]),
    ).toEqual([{ type: 'text', text: 'One' }]);
  });

  it('keeps the spaces at the end of code, which show in its box', () => {
    const content = [
      { type: 'text', text: 'a  ', marks: [{ type: 'code' }] },
      BREAK,
      { type: 'text', text: 'b' },
    ];

    expect(withLineEndsTrimmed(content)).toEqual(content);
  });

  it('keeps the spaces before words and a no-break space at the end', () => {
    const content = [
      BREAK,
      { type: 'text', text: '  One' },
      BREAK,
      { type: 'text', text: 'Two\u00a0' },
    ];

    expect(withLineEndsTrimmed(content)).toEqual(content);
  });
});

describe('withHeadingWordsTrimmed', () => {
  it.each([
    ['spaces before its words', '##   Steps', '## Steps'],
    ['spaces and tabs after its words', '## Steps \t ', '## Steps'],
    ['both', '# \t Steps  ', '# Steps'],
    ['spaces inside, which stay', '## Steps  to take', '## Steps  to take'],
    ['no words', '##   ', '##'],
    ['no-break spaces around its words', '## \u00a0Steps \u00a0', '## Steps'],
    ['nothing to trim', '## Steps', '## Steps'],
  ])('takes %s off', (_what, heading, written) => {
    expect(withHeadingWordsTrimmed(heading)).toBe(written);
  });
});

describe('withLaterLinesLazy', () => {
  it('marks the later lines of an item’s paragraph, so they go without its indentation', () => {
    const lines = withLaterLinesLazy('Call  \nback  \n\\# now');

    expect(lines).toBe(`Call  ${LAZY_LINE_END}back  ${LAZY_LINE_END}\\# now`);
    expect(withLazyLineEnds(lines)).toBe('Call  \nback  \n\\# now');
  });

  it.each([
    ['a space', 'Call  \n back'],
    ['a quotation’s mark', 'Call  \n> back'],
    ['a number sign', 'Call  \n#back'],
    ['a tag', 'Call  \n<b>'],
    ['a table’s mark in it', 'Call  \n\\| - |'],
  ])(
    'keeps the indentation of a later line with %s, which its item’s end depends on',
    (_what, text) => {
      expect(withLaterLinesLazy(text)).toBe(text);
    },
  );
});

describe('headingWordsSpan', () => {
  const BOLD = [{ type: 'bold' }];
  const CODE = [{ type: 'code' }];

  it.each([
    ['around one text', [{ type: 'text', text: ' \u00a0Steps\t ' }], [2, 7]],
    [
      'in other formatting than the words',
      [
        { type: 'text', text: ' ', marks: BOLD },
        { type: 'text', text: '\u00a0One ' },
        { type: 'text', text: 'two ', marks: BOLD },
        { type: 'text', text: '\u00a0 ' },
      ],
      [2, 9],
    ],
    ['of a heading of only spaces', [{ type: 'text', text: ' \u00a0' }], [2, 2]],
    ['but those in code', [{ type: 'text', text: ' a ', marks: CODE }], [0, 3]],
    ['but those beside a mention', [{ type: 'text', text: ' Ask ' }, { type: 'mention' }], [1, 6]],
    ['of which it has none', [{ type: 'text', text: 'Steps  to take' }], [0, 14]],
    ['of a heading without words', [], [0, 0]],
  ])('leaves out the spaces %s', (_where, words, span) => {
    expect(headingWordsSpan(words)).toEqual(span);
  });
});

describe('withHeadingEndAsText', () => {
  it.each([
    ['a # after a space', '## Step #', '## Step \\#'],
    ['two # after a space', '## Step ##', '## Step #\\#'],
    ['a # after a tab', '## Step\t#', '## Step\t\\#'],
    ['a # and spaces after it', '## Step #  ', '## Step \\#  '],
    ['only a #', '## #', '## \\#'],
    ['only two #', '# ##', '# #\\#'],
    ['a # after another', '###### # #', '###### # \\#'],
  ])('keeps %s at the end as text', (_what, heading, written) => {
    expect(withHeadingEndAsText(heading)).toBe(written);
  });

  it.each([
    ['a # in a word', '## Written in C#'],
    ['a # after an escaped backslash', '## a \\\\#'],
    ['a # in bold', '## **Step #**'],
    ['a # after a no-break space', '## Step\u00a0#'],
    ['a # before more words', '## # Step'],
    ['no words', '## '],
    ['its marks alone', '##'],
    ['nothing', ''],
  ])('leaves a heading with %s as it is', (_what, heading) => {
    expect(withHeadingEndAsText(heading)).toBe(heading);
  });
});
