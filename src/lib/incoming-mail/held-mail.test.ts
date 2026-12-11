/**
 * @file Unit tests for the rules of mails held to raise requests (decision
 * 0075): the link's address and the title a held mail's request gets.
 */
import { describe, expect, it } from 'vitest';

import { REQUEST_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { heldMailPath, heldTitle } from './held-mail';

describe('heldMailPath', () => {
  it('puts the token in the link as one part of the address', () => {
    expect(heldMailPath('abc-123_XYZ')).toBe('/mail/abc-123_XYZ');
    expect(heldMailPath('a/b?c')).toBe('/mail/a%2Fb%3Fc');
  });
});

describe('heldTitle', () => {
  it('takes the subject, as one cleaned line', () => {
    expect(heldTitle('  The printer\tjams \r\n again ', 'Some text')).toBe(
      'The printer jams again',
    );
  });

  it('leaves out control and hidden characters', () => {
    expect(heldTitle('Toner\u0007 low​‮', 'Text')).toBe('Toner low');
  });

  it('takes the text’s first written line without a subject, or with an empty one', () => {
    expect(heldTitle(null, '\n  \n  Toner low  \nOrder more.\n')).toBe('Toner low');
    expect(heldTitle(' ​ ', 'Toner low')).toBe('Toner low');
  });

  it('is empty when there’s neither', () => {
    expect(heldTitle(null, '')).toBe('');
    expect(heldTitle('', ' \n ')).toBe('');
  });

  it('cuts it to a title’s length, never in the middle of an emoji', () => {
    const long = 'a'.repeat(REQUEST_TITLE_MAX_LENGTH + 20);
    expect(heldTitle(long, '')).toBe('a'.repeat(REQUEST_TITLE_MAX_LENGTH));

    const emoji = `${'a'.repeat(REQUEST_TITLE_MAX_LENGTH - 1)}😀`;
    expect(heldTitle(emoji, '')).toBe('a'.repeat(REQUEST_TITLE_MAX_LENGTH - 1));
  });

  it('leaves no space at the end of a cut title', () => {
    const spaced = `${'a'.repeat(REQUEST_TITLE_MAX_LENGTH - 1)} b`;
    expect(heldTitle(spaced, '')).toBe('a'.repeat(REQUEST_TITLE_MAX_LENGTH - 1));
  });
});
