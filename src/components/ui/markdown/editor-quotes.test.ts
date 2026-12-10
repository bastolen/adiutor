/**
 * @file Tests for taking a quotation's lines as the server does: which lines
 * without `>` go on in it, as what, and where it ends.
 */
import { describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import { quotationLines } from './editor-quotes';

/**
 * A quotation's lines, from lines of a text.
 *
 * @param lines - The lines.
 * @returns The quotation's lines, as written and as read.
 */
const quotationOf = (...lines: string[]) =>
  quotationLines(lines.join('\n')) ?? { raw: '', text: '' };

describe('quotationLines', () => {
  it('takes its own lines without their mark', () => {
    expect(quotationOf('> Call', '>back', '> Close')).toEqual({
      raw: '> Call\n>back\n> Close',
      text: 'Call\nback\nClose',
    });
  });

  it.each([
    ['after its mark as spaces, one taken with the mark', '>\tCall', '  Call'],
    ['after its mark and a space as spaces', '> \tCall', '  Call'],
    ['after a list item’s marker as spaces', '> -\tCall\tback', '- Call\tback'],
    ['in words as it is', '> Call\tback', 'Call\tback'],
    ['in code as it is', '>     \tx', '    \tx'],
  ])('reads a tab %s', (_what, line, text) => {
    expect(quotationOf(line).text).toBe(text);
  });

  it('reads a tab at the start of fenced code as it is', () => {
    expect(quotationOf('> ```', '> \tx', '> ```').text).toBe('```\n\tx\n```');
  });

  it('ends code at a fence after a tab of two columns, and not after a tab left in what it’s in', () => {
    const lines = '> ```\n> \t```\n> x';

    expect(quotationLines(lines)?.text).toBe('```\n  ```\nx');
    expect(quotationLines(lines, false, true)?.text).toBe('```\n\t```\nx');
  });

  it('takes a line without > that goes on in its words, and its own lines after it', () => {
    expect(quotationOf('> Call', 'back', '> 2. Close')).toEqual({
      raw: '> Call\nback\n> 2. Close',
      text: 'Call\0back\n2. Close',
    });
  });

  it('joins a lazy line to the line above, where it starts no block', () => {
    expect(quotationOf('> - Call', '    > back').text).toBe('- Call\0\x01\x01\x01\x01> back');
    expect(quotationOf('> Call', '===', 'back').text).toBe('Call\0===\0back');
  });

  it('keeps a lazy line after a link’s definition on a line of its own, as words that start no block', () => {
    expect(quotationOf('> [x]: /a', '===', 'back').text).toBe('[x]: /a\n\\===\nback');
    expect(quotationOf('> [x]: /a', '>', '> Call', 'back').text).toBe('[x]: /a\n\nCall\0back');
  });

  it('keeps a lazy line above a row of dashes of its own on a line of its own, a table’s header', () => {
    expect(quotationOf('> Call', '| x |', '> | - |').text).toBe('Call\n| x |\n| - |');
    expect(quotationOf('> Call', 'back', '| x |', '> | - |').text).toBe('Call\0back\n| x |\n| - |');
    expect(quotationOf('> Call', '| x |', '| - |').text).toBe('Call\0| x |\0| - |');
  });

  it.each([
    ['a list item of any number', ['> Call', '2. back'], '> Call'],
    ['an empty list item', ['> Call', '-'], '> Call'],
    ['a line under a heading', ['> # Steps', 'back'], '> # Steps'],
    ['a line under an empty line of its own', ['> Call', '>', 'back'], '> Call\n>'],
    ['a line under a heading in a list item', ['> - # Steps', 'back'], '> - # Steps'],
    ['a line under a table', ['> | x |', '> | - |', 'back'], '> | x |\n> | - |'],
    ['a line under open code', ['> ```', '> code', 'back'], '> ```\n> code'],
    [
      'a line under code after an empty line in a list item',
      ['> - a', '>', '>       code', 'back'],
      '> - a\n>\n>       code',
    ],
  ])('ends at %s', (_what, lines, raw) => {
    expect(quotationOf(...lines).raw).toBe(raw);
  });

  it('takes a lazy line under words after an empty line in a list item, indented there', () => {
    expect(quotationOf('> - Call', '>', '>     back', 'Close')).toEqual({
      raw: '> - Call\n>\n>     back\nClose',
      text: '- Call\n\n    back\0Close',
    });
  });

  it('takes nothing from a text that starts otherwise', () => {
    expect(quotationLines('Call\n> back')).toBeUndefined();
  });

  it('looks at each line once, also in a long quotation of lazy lines', () => {
    const lines = Array.from({ length: 20_000 }, (_unused, index) =>
      index % 2 === 0 ? '> > - a' : 'b',
    );

    const { result: quotation, ms } = cpuTimeOf(() => quotationOf(...lines));
    expect(quotation.raw).toBe(lines.join('\n'));
    // Far more than this takes; looking at the lines again for each would take many seconds.
    expect(ms).toBeLessThan(1000);
  });
});
