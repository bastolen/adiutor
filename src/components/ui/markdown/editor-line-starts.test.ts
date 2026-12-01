/**
 * @file Tests for writing a paragraph's lines so they stay text and one
 * paragraph: their starts, the lines hard breaks leave empty, and their ends;
 * and a heading's end.
 */
import { describe, expect, it } from 'vitest';

import {
  withHeadingEndAsText,
  withLineEndsTrimmed,
  withLineStartsEscaped,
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
    ['a heading after a few spaces', ' # Heading', ' \\# Heading'],
    ['a list after a few spaces', '   1. item', '   1\\. item'],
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

  it('reads code only at the start of a paragraph, as Markdown does', () => {
    expect(withLineStartsEscaped('Note  \n    more')).toBe('Note  \n    more');
  });

  it('keeps a start after a no-break space as text, which Tiptap reads in an ordered list as indentation', () => {
    expect(withLineStartsEscaped('a  \n\u00a0# x')).toBe('a  \n\u00a0\\# x');
  });

  it('keeps a start after spaces or a tab on a later line as text, as a list item writes it', () => {
    expect(withLineStartsEscaped('a  \n\t# x  \n  - y  \n    -- -')).toBe(
      'a  \n\t\\# x  \n  \\- y  \n    \\-- -',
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
    ['three spaces', '   three'],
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
    ['nothing', ''],
  ])('leaves a heading with %s as it is', (_what, heading) => {
    expect(withHeadingEndAsText(heading)).toBe(heading);
  });
});
