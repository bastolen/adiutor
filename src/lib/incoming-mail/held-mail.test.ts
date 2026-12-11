/**
 * @file Unit tests for the rules of mails held to raise requests (decision
 * 0075): the link's address, the title a held mail's request gets, and the
 * request a held mail's subject names.
 */
import { describe, expect, it } from 'vitest';

import { REQUEST_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { heldMailPath, heldTitle, subjectRequestNumber } from './held-mail';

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

describe('subjectRequestNumber', () => {
  it('finds a request number written with the prefix, in any case', () => {
    expect(subjectRequestNumber('Re: AD-142 printer jams', 'AD')).toBe(142);
    expect(subjectRequestNumber('About ad-7', 'AD')).toBe(7);
    expect(subjectRequestNumber('[AD-12] The printer', 'AD')).toBe(12);
    expect(subjectRequestNumber('Fwd: (HELP-9), again', 'HELP')).toBe(9);
  });

  it('takes the first number when the subject names several', () => {
    expect(subjectRequestNumber('AD-12 and AD-13', 'AD')).toBe(12);
  });

  it('finds none in a subject without one', () => {
    expect(subjectRequestNumber('The printer jams', 'AD')).toBeNull();
    expect(subjectRequestNumber('', 'AD')).toBeNull();
    expect(subjectRequestNumber(null, 'AD')).toBeNull();
    expect(subjectRequestNumber('Request 142', 'AD')).toBeNull();
    expect(subjectRequestNumber('AD 142', 'AD')).toBeNull();
  });

  it('finds none written with another prefix', () => {
    expect(subjectRequestNumber('Re: OLD-142', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: AD-142', 'ADX')).toBeNull();
  });

  it('finds none inside a longer word or number', () => {
    expect(subjectRequestNumber('Re: XAD-142', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: 2AD-142', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: AD-142x', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: ÄAD-142', 'AD')).toBeNull();
  });

  it('finds none that isn’t a number a request can have', () => {
    expect(subjectRequestNumber('Re: AD-0', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: AD-0142', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: AD-1234567890', 'AD')).toBeNull();
    expect(subjectRequestNumber('Re: AD-123456789', 'AD')).toBe(123_456_789);
  });

  it('reads no pattern from a prefix that isn’t one', () => {
    expect(subjectRequestNumber('Re: .*-1', '.*')).toBeNull();
    expect(subjectRequestNumber('Re: AD-1', '')).toBeNull();
  });
});
