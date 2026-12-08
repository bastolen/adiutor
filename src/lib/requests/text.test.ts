/**
 * @file Tests for cleaning a request's text and finding the links in it.
 */
import { describe, expect, it } from 'vitest';

import {
  autolinksAfter,
  autolinkTarget,
  cleanMultilineText,
  isStaffPage,
  LINKED_ADDRESS_MAX_LENGTH,
  linkTarget,
  splitLinks,
  textLinkTarget,
  webAddress,
  withoutHiddenCharacters,
} from './text';

describe('withoutHiddenCharacters', () => {
  it('drops what nobody can see, and keeps tabs, every end of a line and the spaces around a text', () => {
    expect(
      withoutHiddenCharacters(' \u{202E}one\u{200B}\r\ntwo\t\u0007\u{2028}three\u{2029} '),
    ).toBe(' one\r\ntwo\t\u{2028}three\u{2029} ');
  });
});

describe('cleanMultilineText', () => {
  it('turns every line ending into a line break', () => {
    expect(cleanMultilineText('one\r\ntwo\rthree\u{2028}four\u{2029}five\nsix')).toBe(
      'one\ntwo\nthree\nfour\nfive\nsix',
    );
  });

  it('keeps tabs, blank lines and the spaces inside the text', () => {
    expect(cleanMultilineText('Steps:\n\n\t1. Open  the page')).toBe(
      'Steps:\n\n\t1. Open  the page',
    );
  });

  it('trims the text', () => {
    expect(cleanMultilineText('\n  The printer is broken.  \r\n')).toBe('The printer is broken.');
  });

  it('drops control characters, also the null character the database refuses', () => {
    expect(cleanMultilineText('bro\u0000ken\u0007 \u007fprinter\u0085')).toBe('broken printer');
  });

  it('drops invisible characters and text direction marks', () => {
    expect(cleanMultilineText('\u{FEFF}invoice\u{202E}gnp.exe\u{200B}')).toBe('invoicegnp.exe');
  });

  it('keeps the joiners that some scripts and emoji need', () => {
    expect(cleanMultilineText('می\u{200C}خواهم 👩\u{200D}💻')).toBe('می\u{200C}خواهم 👩\u{200D}💻');
  });

  it('leaves nothing of a text made of characters nobody sees', () => {
    expect(cleanMultilineText(' \u{200B}\r\n\u0000 ')).toBe('');
  });
});

describe('splitLinks', () => {
  it('returns text without addresses as one piece', () => {
    expect(splitLinks('The printer is broken.')).toEqual([
      { text: 'The printer is broken.', href: null },
    ]);
  });

  it('returns nothing for an empty text', () => {
    expect(splitLinks('')).toEqual([]);
  });

  it('finds addresses with a scheme and keeps the text around them', () => {
    expect(splitLinks('See https://adiutor.dev/docs and http://adiutor.test now')).toEqual([
      { text: 'See ', href: null },
      { text: 'https://adiutor.dev/docs', href: 'https://adiutor.dev/docs' },
      { text: ' and ', href: null },
      { text: 'http://adiutor.test', href: 'http://adiutor.test/' },
      { text: ' now', href: null },
    ]);
  });

  it('leaves the punctuation of the sentence out of the address', () => {
    expect(splitLinks('Is it https://adiutor.dev/a?b=1, or (https://adiutor.dev/c)?')).toEqual([
      { text: 'Is it ', href: null },
      { text: 'https://adiutor.dev/a?b=1', href: 'https://adiutor.dev/a?b=1' },
      { text: ', or (', href: null },
      { text: 'https://adiutor.dev/c', href: 'https://adiutor.dev/c' },
      { text: ')?', href: null },
    ]);
  });

  it('keeps brackets that belong to the address', () => {
    expect(splitLinks('https://adiutor.dev/page_(draft)')).toEqual([
      { text: 'https://adiutor.dev/page_(draft)', href: 'https://adiutor.dev/page_(draft)' },
    ]);
  });

  it('ends an address with brackets of its own before the bracket of the sentence', () => {
    const address = 'https://adiutor.dev/wiki/Printer_(office)';
    expect(splitLinks(`(see ${address})`)).toEqual([
      { text: '(see ', href: null },
      { text: address, href: address },
      { text: ')', href: null },
    ]);
    expect(splitLinks(`[${address}]`)).toEqual([
      { text: '[', href: null },
      { text: address, href: address },
      { text: ']', href: null },
    ]);
  });

  it('ends an address at its own last bracket when more closing brackets and a full stop follow', () => {
    expect(splitLinks('https://adiutor.dev/a_(b)).')).toEqual([
      { text: 'https://adiutor.dev/a_(b)', href: 'https://adiutor.dev/a_(b)' },
      { text: ').', href: null },
    ]);
    expect(splitLinks('((https://adiutor.dev/a_(b)_(c))),')).toEqual([
      { text: '((', href: null },
      { text: 'https://adiutor.dev/a_(b)_(c)', href: 'https://adiutor.dev/a_(b)_(c)' },
      { text: ')),', href: null },
    ]);
  });

  it('keeps full-width and corner brackets the address opened, and leaves out the ones it did not', () => {
    expect(splitLinks('（https://adiutor.dev/x）')).toEqual([
      { text: '（', href: null },
      { text: 'https://adiutor.dev/x', href: 'https://adiutor.dev/x' },
      { text: '）', href: null },
    ]);
    const [inside] = splitLinks('https://adiutor.dev/x（y）');
    expect(inside?.text).toBe('https://adiutor.dev/x（y）');
  });

  it.each([
    ['”', '“https://adiutor.dev/x”'],
    ['’', '‘https://adiutor.dev/x’'],
    ['»', '«https://adiutor.dev/x»'],
    ['›', '‹https://adiutor.dev/x›'],
    ['…', 'https://adiutor.dev/x…'],
    ['。', 'https://adiutor.dev/x。'],
    ['、', 'https://adiutor.dev/x、'],
    ['！', 'https://adiutor.dev/x！'],
    ['？', 'https://adiutor.dev/x？'],
    ['）', 'https://adiutor.dev/x）'],
    ['」', '「https://adiutor.dev/x」'],
    ['』', '『https://adiutor.dev/x』'],
    ['”.', 'https://adiutor.dev/x”.'],
    ['.’»', 'https://adiutor.dev/x.’»'],
  ])('leaves a closing %s out of the address', (closing, text) => {
    const parts = splitLinks(text);
    expect(parts.find((part) => part.href !== null)).toEqual({
      text: 'https://adiutor.dev/x',
      href: 'https://adiutor.dev/x',
    });
    expect(parts.at(-1)).toEqual({ text: closing, href: null });
    expect(parts.map((part) => part.text).join('')).toBe(text);
  });

  it('keeps those marks inside an address', () => {
    expect(splitLinks('https://adiutor.dev/l’atelier/«a»/b')).toEqual([
      {
        text: 'https://adiutor.dev/l’atelier/«a»/b',
        href: 'https://adiutor.dev/l%E2%80%99atelier/%C2%ABa%C2%BB/b',
      },
    ]);
  });

  it('links only what was spelled out with http or https', () => {
    const text =
      'adiutor.dev www.adiutor.dev javascript:alert(1) ftp://adiutor.dev mailto:a@adiutor.dev';
    expect(splitLinks(text)).toEqual([{ text, href: null }]);
  });

  it('leaves an address with a user name or password before its host as text', () => {
    const text =
      'See https://adiutor.dev@adiutor.test/docs or https://sam:secret@adiutor.dev/docs.';
    expect(splitLinks(text)).toEqual([{ text, href: null }]);
  });

  it('leaves an address without a host as text', () => {
    expect(splitLinks('https:// and https://.')).toEqual([
      { text: 'https:// and https://.', href: null },
    ]);
  });

  it('gives back the whole text when its pieces are joined', () => {
    const text = 'a https://adiutor.dev. b (https://adiutor.dev/x), c';
    expect(
      splitLinks(text)
        .map((part) => part.text)
        .join(''),
    ).toBe(text);
  });

  it('links an address up to the longest it links, and leaves a longer one as text', () => {
    const longest = `https://adiutor.dev/${'a'.repeat(LINKED_ADDRESS_MAX_LENGTH - 20)}`;
    expect(splitLinks(`${longest}.`)).toEqual([
      { text: longest, href: longest },
      { text: '.', href: null },
    ]);
    const text = `See ${longest}a.`;
    expect(splitLinks(text)).toEqual([{ text, href: null }]);
  });

  it('takes a long run of punctuation and closing brackets off an address in time in proportion to it', () => {
    const address = `https://x${'.'.repeat(2000)}x`;
    const brackets = ')'.repeat(2000);

    const started = performance.now();
    const parts = splitLinks(`${address}${brackets}`);
    const took = performance.now() - started;

    expect(parts).toEqual([
      { text: address, href: `https://x${'.'.repeat(2000)}x/` },
      { text: brackets, href: null },
    ]);
    // Looking for the punctuation again after each bracket took seconds; reading once, milliseconds.
    expect(took).toBeLessThan(1000);
  });

  it('reads a text that is shown as written because it nests too deep, quickly', () => {
    // The most a reply holds: nested deeper than a page formats, so it's shown as it was written.
    const text = `${'>'.repeat(101)} https://x${'.'.repeat(6600)}x${')'.repeat(3300)}`;

    const started = performance.now();
    const parts = splitLinks(text);
    const took = performance.now() - started;

    // Far longer than any address it links, so it's text, as it was written.
    expect(parts).toEqual([{ text, href: null }]);
    expect(took).toBeLessThan(1000);
  });
});

describe('linkTarget', () => {
  it('gives whole http and https addresses, as a browser reads them', () => {
    expect(linkTarget('https://adiutor.dev/docs?page=2#top')).toBe(
      'https://adiutor.dev/docs?page=2#top',
    );
    expect(linkTarget('http://www.adiutor.dev')).toBe('http://www.adiutor.dev/');
  });

  it.each([
    // eslint-disable-next-line no-script-url -- An address the rule under test must refuse.
    'javascript:alert(1)',
    // eslint-disable-next-line no-script-url -- The same address in capitals.
    'JAVASCRIPT:alert(1)',
    'data:text/html,hello',
    'mailto:user@adiutor.dev',
    'ftp://adiutor.dev/file',
    '/admin/settings/staff',
    '//adiutor.dev/docs',
    '#top',
    'adiutor.dev',
    'https://',
    '',
  ])('gives nothing for %s', (address) => {
    expect(linkTarget(address)).toBeNull();
  });

  it.each([
    ['a user name', 'https://sam@adiutor.dev/docs'],
    ['a user name and a password', 'https://sam:secret@adiutor.dev/docs'],
    ['a password alone', 'https://:secret@adiutor.dev/docs'],
    ['a user name that looks like a host', 'https://adiutor.dev@adiutor.test/docs'],
    ['a user name after a backslash read as a slash', 'https:\\\\adiutor.dev@adiutor.test/docs'],
  ])('gives nothing for an address with %s before its host', (_what, address) => {
    expect(linkTarget(address)).toBeNull();
  });
});

describe('webAddress', () => {
  it('reads a whole http or https address as a browser does, with a user name too', () => {
    expect(webAddress('HTTPS://Adiutor.dev/docs')?.href).toBe('https://adiutor.dev/docs');
    expect(webAddress('https://adiutor.dev@adiutor.test/docs')?.hostname).toBe('adiutor.test');
  });

  it.each(['mailto:user@adiutor.dev', '/admin/users', 'adiutor.dev', 'https://', ''])(
    'gives nothing for %s',
    (address) => {
      expect(webAddress(address)).toBeNull();
    },
  );
});

describe('autolinkTarget', () => {
  it('links an address that starts with www. to http, as GitHub Flavored Markdown does', () => {
    expect(autolinkTarget('www.adiutor.dev/docs?page=2')).toBe(
      'http://www.adiutor.dev/docs?page=2',
    );
    expect(autolinkTarget('www.adiutor.dev')).toBe('http://www.adiutor.dev/');
  });

  it('reads www. in capitals too, as the server’s parser does', () => {
    expect(autolinkTarget('WWW.Adiutor.dev/Docs')).toBe('http://www.adiutor.dev/Docs');
  });

  it('gives a whole http or https address as it is', () => {
    expect(autolinkTarget('https://adiutor.dev/docs')).toBe('https://adiutor.dev/docs');
    expect(autolinkTarget('http://www.adiutor.dev/docs')).toBe('http://www.adiutor.dev/docs');
  });

  it('keeps an @ in the path of a www. address', () => {
    expect(autolinkTarget('www.adiutor.dev/team/@sam')).toBe('http://www.adiutor.dev/team/@sam');
  });

  it.each([
    'adiutor.dev',
    'wwww.adiutor.dev',
    // An email address to GitHub Flavored Markdown, which never links.
    'www.sam@adiutor.dev',
    // GitHub Flavored Markdown links it, but to the host after the user name and password.
    'www.sam:secret@adiutor.dev',
    'https://adiutor.dev@adiutor.test/docs',
    'www',
    'docs.adiutor.dev/www.html',
    'mailto:user@adiutor.dev',
    // eslint-disable-next-line no-script-url -- An address the rule under test must refuse.
    'javascript:alert(1)',
    '/admin/settings/staff',
    '',
  ])('gives nothing for %s, which doesn’t link by itself', (address) => {
    expect(autolinkTarget(address)).toBeNull();
  });
});

describe('autolinksAfter', () => {
  it.each([
    ['the start of a text', ''],
    ['a space', 'See '],
    ['a tab', 'See\t'],
    ['a line break', 'See\n'],
    ['a no-break space', 'See '],
    ['a full stop', 'a.'],
    ['a slash', 'docs.adiutor.dev/'],
    ['a bracket', '('],
    ['an asterisk', '**'],
    ['a symbol', '$'],
  ])('lets a www. address start after %s, as the server does', (_what, before) => {
    expect(autolinksAfter(before, 'www.adiutor.dev')).toBe(true);
    expect(autolinksAfter(before, 'WWW.adiutor.dev')).toBe(true);
  });

  it.each([
    ['a letter', 'w'],
    ['a capital', 'A'],
    ['a digit', '1'],
    ['a letter with an accent', 'é'],
    ['a letter with an accent of its own', 'é'],
    ['a digit of another script', '٣'],
    ['an emoji', '😀'],
  ])('keeps a www. address from starting after %s, as the server does', (_what, before) => {
    expect(autolinksAfter(before, 'www.adiutor.dev')).toBe(false);
    expect(autolinksAfter(before, 'wWw.adiutor.dev')).toBe(false);
  });

  it.each([
    ['the start of a text', ''],
    ['a space', 'See '],
    ['a digit', '1'],
    ['a letter with an accent', 'é'],
    ['an emoji', '😀'],
    ['an underscore', '_'],
  ])('lets an address with a scheme start after %s, as the server does', (_what, before) => {
    expect(autolinksAfter(before, 'https://adiutor.dev')).toBe(true);
    expect(autolinksAfter(before, 'HTTP://adiutor.dev')).toBe(true);
  });

  it('keeps an address with a scheme from starting after a letter from a to z', () => {
    expect(autolinksAfter('x', 'https://adiutor.dev')).toBe(false);
    expect(autolinksAfter('X', 'HTTPS://adiutor.dev')).toBe(false);
    expect(autolinksAfter('See x', 'http://adiutor.dev')).toBe(false);
  });

  it('reads a numeric character reference before a www. address as its character', () => {
    expect(autolinksAfter('&#65;', 'www.adiutor.dev')).toBe(false);
    expect(autolinksAfter('&#x41;', 'www.adiutor.dev')).toBe(false);
    expect(autolinksAfter('&#38;', 'www.adiutor.dev')).toBe(true);
    // Not a character, or a control character: the replacement character, a symbol.
    expect(autolinksAfter('&#xD800;', 'www.adiutor.dev')).toBe(true);
    expect(autolinksAfter('&#0;', 'www.adiutor.dev')).toBe(true);
    expect(autolinksAfter('&#127;', 'www.adiutor.dev')).toBe(true);
    expect(autolinksAfter('&#xFDD0;', 'www.adiutor.dev')).toBe(true);
    expect(autolinksAfter('a&#1234567;', 'www.adiutor.dev')).toBe(true);
    // Too long to be a reference: its `;`.
    expect(autolinksAfter('&#12345678;', 'www.adiutor.dev')).toBe(true);
    // A tab and a line break stay what they are.
    expect(autolinksAfter('&#9;', 'www.adiutor.dev')).toBe(true);
    expect(autolinksAfter('&#x10FFFD;', 'www.adiutor.dev')).toBe(false);
    // An address with a scheme only minds the reference's `;`, as the server does.
    expect(autolinksAfter('&#65;', 'https://adiutor.dev')).toBe(true);
  });

  it('says nothing against any other text, which isn’t an address that starts there', () => {
    expect(autolinksAfter('w', 'ww.adiutor.dev')).toBe(true);
    expect(autolinksAfter('x', 'ftp://adiutor.dev')).toBe(true);
  });
});

/** Adiutor's own address, as the server has it. */
const APP = 'https://adiutor.dev';

/** A user's page for the staff, as a browser copies a link to it: whole, with the user's ID. */
const USER_PAGE = 'https://adiutor.dev/admin/users/019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b';

describe('isStaffPage', () => {
  it.each([
    USER_PAGE,
    'https://adiutor.dev/admin',
    'https://adiutor.dev/admin/companies?page=2#list',
    'http://adiutor.dev/admin/logs',
    'https://ADIUTOR.dev:8443/Admin/users',
    'https://adiutor.dev/requests/../admin/users',
    // Never a link, but still kept out of a text where pages for the staff are.
    'https://sam@adiutor.dev/admin/users/1',
    'https://sam:secret@adiutor.dev/admin',
  ])('takes %s for a page for the staff', (address) => {
    expect(isStaffPage(address, APP)).toBe(true);
  });

  it.each([
    'https://adiutor.dev/requests/AD-142',
    'https://adiutor.dev/administration',
    'https://adiutor.dev/account?from=/admin/users',
    'https://adiutor.dev/requests//admin',
    'https://help.adiutor.dev/admin/users',
    'https://adiutor.test/admin/users',
    'https://adiutor.test//admin/users',
    'https://adiutor.dev@adiutor.test/admin/users',
    '/admin/users',
    'mailto:admin@adiutor.dev',
    '',
  ])('takes %s for no page for the staff', (address) => {
    expect(isStaffPage(address, APP)).toBe(false);
  });

  it('knows no page for the staff without an address of Adiutor’s own', () => {
    expect(isStaffPage(USER_PAGE, '')).toBe(false);
  });

  it.each([
    ['its letters percent-encoded', 'https://adiutor.dev/%61dmin/users/1'],
    ['its slash percent-encoded', 'https://adiutor.dev/admin%2Fusers/1'],
    ['repeated slashes', 'https://adiutor.dev//admin/users/1'],
    ['more repeated slashes', 'https://adiutor.dev///admin//users'],
    ['repeated slashes percent-encoded', 'https://adiutor.dev/%2F%2Fadmin'],
    ['a backslash', 'https://adiutor.dev/\\admin/users/1'],
    ['two backslashes after the host', 'https://adiutor.dev\\\\admin'],
    ['a backslash percent-encoded', 'https://adiutor.dev/%5Cadmin/users/1'],
    ['Adiutor’s host with a trailing dot', 'https://adiutor.dev./admin/users/1'],
    ['a path that can’t be decoded, on Adiutor’s host', 'https://adiutor.dev/%E0%A4%A/admin'],
  ])('takes a page for the staff with %s for one', (_how, address) => {
    expect(isStaffPage(address, APP)).toBe(true);
    expect(isStaffPage('https://adiutor.dev/admin', 'https://adiutor.dev.')).toBe(true);
  });

  it('takes a path that can’t be decoded on another site for no page for the staff', () => {
    expect(isStaffPage('https://adiutor.test/%E0%A4%A/admin', APP)).toBe(false);
  });
});

describe('textLinkTarget', () => {
  it('links a page for the staff only in a text only the staff read', () => {
    expect(textLinkTarget(USER_PAGE, APP)).toBeNull();
    expect(textLinkTarget('https://ADIUTOR.dev/Admin', APP)).toBeNull();
    expect(textLinkTarget(USER_PAGE, null)).toBe(USER_PAGE);
  });

  it('links any other whole web address, and nothing else, as linkTarget does', () => {
    expect(textLinkTarget('https://adiutor.dev/docs', APP)).toBe('https://adiutor.dev/docs');
    expect(textLinkTarget('https://adiutor.test/admin/users/1', APP)).toBe(
      'https://adiutor.test/admin/users/1',
    );
    expect(textLinkTarget('/admin/users/1', APP)).toBeNull();
    expect(textLinkTarget('mailto:user@adiutor.dev', null)).toBeNull();
    expect(textLinkTarget('https://adiutor.dev@adiutor.test/docs', null)).toBeNull();
  });
});
