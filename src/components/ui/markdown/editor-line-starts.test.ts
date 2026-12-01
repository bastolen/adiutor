/**
 * @file Tests for writing a paragraph's line starts so they stay text.
 */
import { describe, expect, it } from 'vitest';

import { withLineStartsEscaped } from './editor-line-starts';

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
