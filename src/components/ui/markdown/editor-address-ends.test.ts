/**
 * @file Tests for where the server ends an address written out, as the
 * editor copies it.
 */
import { describe, expect, it } from 'vitest';

import { autolinksAfter } from '@/lib/requests';

import cpuTimeOf from '../../../../tests/cpu-time';
import {
  addressesKeptAsText,
  bracketDepth,
  emailAddressEnd,
  endsInAddress,
  micromarkAddress,
  serverAddress,
  serverAddresses,
  spelledAddress,
  spelledAddressStart,
  spelledStartBefore,
} from './editor-address-ends';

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

describe('serverAddresses', () => {
  it('finds no address right after a letter as typed', () => {
    expect(serverAddresses('bwww.intranet', autolinksAfter)).toEqual([]);
    expect(serverAddresses('bhttps://adiutor.dev', autolinksAfter)).toEqual([]);
  });

  it.each([
    ['the end of bold or italics', '*'],
    ['the end of strikethrough', '~'],
    ['the end of code', '`'],
    ['the end of a link', ')'],
  ])('finds an address after %s written before it, as the server does', (_what, written) => {
    /**
     * The character written before a place: the mark, before the address.
     *
     * @param place - The place.
     * @returns The mark there, else nothing.
     */
    const before = (place: number) => (place === 1 ? written : undefined);

    expect(serverAddresses('bwww.intranet', autolinksAfter, before)).toEqual([
      { start: 1, end: 12, text: 'www.intranet', href: 'http://www.intranet' },
    ]);
    expect(serverAddresses('bhttps://adiutor.dev', autolinksAfter, before)).toEqual([
      { start: 1, end: 19, text: 'https://adiutor.dev', href: 'https://adiutor.dev' },
    ]);
  });
});

describe('emailAddressEnd', () => {
  it.each([
    ['sam@adiutor.dev now', '', 15],
    ['sam.lee+a_b@www.adiutor.dev.', '(', 27],
    ['www.sam@adiutor.dev)', ' ', 19],
    ['sam@adiutor', '', 0],
    ['sam@adiutor.dev1', '', 0],
    ['sam@adiutor.dev_', '', 0],
    ['am@adiutor.dev', 's', 0],
    ['sam@adiutor.dev', '/', 0],
  ])('ends the email address in %j after %j where micromark does', (text, before, end) => {
    expect(emailAddressEnd(text, before, false)).toBe(end);
  });

  it('finds none inside a square bracket that’s still open', () => {
    expect(emailAddressEnd('sam@adiutor.dev', '[', true)).toBe(0);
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

describe('endsInAddress', () => {
  it.each([
    ['a www.', 'See www.adiutor.dev'],
    ['an https address', 'See https://adiutor.dev/a'],
    ['an address in bold', 'See **www.adiutor.dev**'],
    ['an address after other characters of its word', '(www.adiutor.dev)'],
    ['an address that ends in an escaped bracket', 'www.adiutor.dev\\](a)'],
  ])('knows words that end in %s', (_what, words) => {
    expect(endsInAddress(words)).toBe(true);
  });

  it.each([
    ['another word', 'www.adiutor.dev now'],
    ['a space', 'www.adiutor.dev '],
    ['a link written with its address', '[www.adiutor.dev](http://www.adiutor.dev)'],
    ['such a link in bold', '**[www.adiutor.dev](http://www.adiutor.dev)**'],
  ])('knows words that end in %s as none', (_what, words) => {
    expect(endsInAddress(words)).toBe(false);
  });

  it('looks only at the words before a place in them', () => {
    expect(endsInAddress('www.adiutor.dev\tx', 15)).toBe(true);
    expect(endsInAddress('a www.adiutor.dev', 1)).toBe(false);
  });
});

describe('micromarkAddress', () => {
  it('links `www.` ending in its dot to `http://www`, as micromark does', () => {
    expect(micromarkAddress('www.] and more', '', false)).toEqual({
      end: 3,
      href: 'http://www',
      text: 'www',
    });
    expect(serverAddresses('see www.]', autolinksAfter)).toEqual([
      { start: 4, end: 3, text: 'www', href: 'http://www' },
    ]);
  });

  it('reads `www.` before whitespace, but not at the end of the text', () => {
    expect(micromarkAddress('www.\u00a0]', '[', false)).toEqual({
      end: 3,
      href: 'http://www',
      text: 'www',
    });
    expect(micromarkAddress('www. today', ' ', false)?.end).toBe(3);
    expect(micromarkAddress('www.', ' ', false)).toBeNull();
  });
});

describe('spelled addresses', () => {
  it('finds an address that starts only once its references and escapes are read', () => {
    expect(spelledAddressStart('https:&#47;&#47;adiutor.dev/docs')).toBe(true);
    expect(spelledAddressStart('www&#46;adiutor.dev')).toBe(true);
    expect(spelledAddressStart('www\\.adiutor.dev')).toBe(true);
    expect(spelledAddressStart('https://adiutor.dev')).toBe(false);
    expect(spelledAddressStart('docs&#46;adiutor.dev')).toBe(false);
  });

  it('ends it where remark’s pass does, after what may come before one', () => {
    /**
     * The plain text of a word: all of it.
     *
     * @param word - The word.
     * @returns Its length.
     */
    const run = (word: string) => word.length;
    expect(spelledAddress('https:&#47;&#47;adiutor.dev/docs, today', ' ', run)).toEqual({
      end: 32,
      href: 'https://adiutor.dev/docs',
      text: 'https://adiutor.dev/docs',
    });
    expect(spelledAddress('https:&#47;&#47;adiutor.dev/docs', 'b', run)).toBeNull();
  });

  it('finds where one starts before a reference, an escape or a colon', () => {
    expect(spelledStartBefore('see https:&#47;&#47;adiutor.dev', 10)).toBe(4);
    expect(spelledStartBefore('see https://adiutor.dev', 9)).toBe(-1);
  });
});

describe('addressesKeptAsText', () => {
  it('writes one remark’s pass would link as a link to nothing', () => {
    expect(addressesKeptAsText('see www.adiutor.dev today', () => true)).toEqual([
      { start: 4, end: 19, escapeAt: null },
    ]);
  });

  it('breaks the start of one micromark would read once the brackets are escaped', () => {
    expect(addressesKeptAsText('[see http://intranet/docs', () => false)).toEqual([
      { start: 5, end: 10, escapeAt: 9 },
    ]);
    expect(addressesKeptAsText('![www.](()', () => false)).toEqual([
      { start: 2, end: 6, escapeAt: 5 },
    ]);
    // Micromark reads `www` before a no-break space, which ends its domain.
    expect(addressesKeptAsText('![[www.\u00a0]](()', () => false)).toEqual([
      { start: 3, end: 7, escapeAt: 6 },
    ]);
  });

  it('writes one remark’s pass would link as the text of a link to nothing', () => {
    expect(addressesKeptAsText('![www.](()', () => true)).toEqual([
      { start: 2, end: 10, escapeAt: null },
    ]);
  });

  it('breaks one remark’s pass would link where it may not be a link', () => {
    expect(addressesKeptAsText('see http://sam@adiutor.dev', () => false)).toEqual([
      { start: 4, end: 9, escapeAt: 8 },
    ]);
  });

  it('leaves a text the server links nothing in as it is', () => {
    expect(
      addressesKeptAsText(
        'see intranet/docs and wwwx.adiutor.dev and ahttp://intranet',
        () => true,
      ),
    ).toEqual([]);
  });

  it('keeps no address inside one remark’s pass reads, which it reads on after', () => {
    /**
     * Whether an address may be a link: not with a square bracket in it.
     *
     * @param href - The address.
     * @returns Whether it may.
     */
    const noBracket = (href: string) => !href.includes('[');

    // `www.[https://adiutor.dev` is one address to remark's pass, which the server shows as text.
    expect(addressesKeptAsText('[ www.[https://adiutor.dev', noBracket)).toEqual([
      { start: 2, end: 6, escapeAt: 5 },
      { start: 7, end: 13, escapeAt: 12 },
    ]);
    // Micromark's link to an email address ends the piece of text remark's pass reads.
    expect(addressesKeptAsText('[ www.[x@adiutor.dev/www.adiutor.dev', noBracket)).toEqual([
      { start: 2, end: 6, escapeAt: 5 },
      { start: 21, end: 36, escapeAt: null },
    ]);
  });

  it('reads a long word full of address starts in no more than its length', () => {
    const texts = ['[www.'.repeat(40_000), 'www.a['.repeat(33_000), 'www._'.repeat(40_000)];

    const { ms } = cpuTimeOf(() => texts.forEach((text) => addressesKeptAsText(text, () => false)));

    // Five seconds is far more than this takes; reading each start's address to the end of its
    // word (or as far as an address is read) would take more.
    expect(ms).toBeLessThan(5000);
  }, 60_000);
});
