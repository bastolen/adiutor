/**
 * @file Tests for where the server ends an address written out, as the
 * editor copies it.
 */
import { describe, expect, it } from 'vitest';

import { autolinksAfter } from '@/lib/requests';

import { bracketDepth, serverAddress, withAddressMarksHidden } from './editor-address-ends';

/**
 * The address the server finds at the start of a text.
 *
 * @param src - The text from the address on.
 * @param before - The character before it.
 * @param inLabel - Whether a `[` before it is still open.
 * @returns What it links to, or `null`.
 */
const linked = (src: string, before = ' ', inLabel = false) =>
  serverAddress(src, { written: before, read: before }, inLabel, (word) => word.length)?.href ??
  null;

describe('serverAddress', () => {
  it.each([
    ['a closing bracket after it', 'www.adiutor.dev] now', 'http://www.adiutor.dev'],
    [
      'a closing round bracket it didn’t open',
      'www.adiutor.dev/a) now',
      'http://www.adiutor.dev/a',
    ],
    ['round brackets it opened', 'www.adiutor.dev/a_(b)_ now', 'http://www.adiutor.dev/a_(b)'],
    ['punctuation after it', 'https://adiutor.dev/a?b=c!. now', 'https://adiutor.dev/a?b=c'],
    ['punctuation inside it', 'www.!www.adiutor.dev now', 'http://www.!www.adiutor.dev'],
    ['a reference after it', 'www.adiutor.dev/a&amp; now', 'http://www.adiutor.dev/a'],
    ['a reference inside it', 'www.adiutor.dev/a&amp;b now', 'http://www.adiutor.dev/a&amp;b'],
    ['a capital www.', 'WWW.Adiutor.dev/Docs, now', 'http://WWW.Adiutor.dev/Docs'],
  ])('ends an address with %s where the server does', (_what, src, href) => {
    expect(linked(src)).toBe(href);
  });

  it('refuses a domain with an underscore in its last two labels, as the server does', () => {
    expect(linked('www.a_b.dev now')).toBeNull();
    expect(linked('www.a_b.adiutor.dev now')).toBe('http://www.a_b.adiutor.dev');
  });

  it('reads the text remark looks through, with references read, after a full stop', () => {
    expect(linked('www.adiutor.dev?q=1&amp;x=2, now', '.')).toBe('http://www.adiutor.dev?q=1&x=2');
  });

  it('reads an address in an open bracket with remark’s rule, as micromark takes none there', () => {
    expect(linked('www.adiutor.dev/a_(b)_: now', '[', true)).toBe('http://www.adiutor.dev/a_(b)_');
  });

  it('looks no further than the plain text it’s given', () => {
    expect(
      serverAddress('www.x/a*b*x', { written: '.', read: '.' }, false, () => 'www.x/a'.length)
        ?.href,
    ).toBe('http://www.x/a');
  });
});

describe('withAddressMarksHidden', () => {
  it('hides the marks of emphasis inside an address micromark reads, keeping the length', () => {
    const text = '*www.adiutor.dev/a*b*" and _x_';

    expect(withAddressMarksHidden(text, autolinksAfter)).toBe('*www.adiutor.dev/aab*" and _x_');
  });

  it('leaves an address only remark reads, and the text around addresses, as it is', () => {
    expect(withAddressMarksHidden('/www.x/a*b*x', autolinksAfter)).toBe('/www.x/a*b*x');
    expect(withAddressMarksHidden('*bold* text', autolinksAfter)).toBe('*bold* text');
  });
});

describe('bracketDepth', () => {
  it('counts square brackets as micromark balances them, a `]` closing the last one open', () => {
    expect(bracketDepth('[a] b')).toBe(0);
    expect(bracketDepth('[[a] b')).toBe(1);
    expect(bracketDepth('a] [b')).toBe(1);
    expect(bracketDepth('] c', 1)).toBe(0);
  });
});
