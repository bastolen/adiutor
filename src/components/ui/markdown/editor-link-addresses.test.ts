/**
 * @file Tests for reading a link's address from Markdown, checking it and
 * writing it back as the server reads and renders it.
 */
import { describe, expect, it } from 'vitest';

import {
  addressAsRead,
  markdownAddress,
  renderedAddress,
  writtenAddress,
} from './editor-link-addresses';

describe('writtenAddress', () => {
  it('gives the address of a link or an image as it was written', () => {
    expect(writtenAddress('[x](https://adiutor.dev/a\\(b "Title")')).toBe(
      'https://adiutor.dev/a\\(b',
    );
    expect(writtenAddress('![x](<https://adiutor.dev/a b>)')).toBe('https://adiutor.dev/a b');
  });

  it('gives nothing for a link written another way', () => {
    expect(writtenAddress('[x][docs]')).toBeNull();
    expect(writtenAddress('<https://adiutor.dev>')).toBeNull();
  });

  it('keeps a no-break space at either end, as the server does', () => {
    expect(writtenAddress('[x](\u00a0https://adiutor.dev/a\u00a0)')).toBe(
      '\u00a0https://adiutor.dev/a\u00a0',
    );
    expect(writtenAddress('[x]( https://adiutor.dev/a\t)')).toBe('https://adiutor.dev/a');
  });

  it('gives nothing for an address with an unbalanced bracket, which is no link', () => {
    expect(writtenAddress('[x](https://adiutor.dev/a(b)')).toBeNull();
  });
});

describe('addressAsRead', () => {
  it('reads a no-break space at the end of an address as part of it', () => {
    expect(addressAsRead('[x](https://adiutor.dev/a&nbsp;\u00a0)', '')).toBe(
      'https://adiutor.dev/a\u00a0\u00a0',
    );
  });

  it('reads escapes and references from how the address was written, in one go', () => {
    expect(addressAsRead('[x](https://adiutor.dev/a&sol\\;b)', 'https://adiutor.dev/a&sol;b')).toBe(
      'https://adiutor.dev/a&sol;b',
    );
    expect(addressAsRead('[x](https://adiutor.dev/&#x40;sam)', '')).toBe(
      'https://adiutor.dev/@sam',
    );
  });

  it('reads only the references of a link defined below the text', () => {
    expect(addressAsRead('[x][docs]', 'https://adiutor.dev/a&amp;b')).toBe(
      'https://adiutor.dev/a&b',
    );
  });
});

describe('renderedAddress', () => {
  it('percent-encodes what doesn’t belong in an address, as the server renders it', () => {
    expect(renderedAddress('https://adiutor.dev\\admin')).toBe('https://adiutor.dev%5Cadmin');
    expect(renderedAddress('https://adiutor.dev/a\nb é')).toBe(
      'https://adiutor.dev/a%0Ab%20%C3%A9',
    );
    expect(renderedAddress('https://adiutor.dev/a%20b?c=d#e')).toBe(
      'https://adiutor.dev/a%20b?c=d#e',
    );
  });
});

describe('markdownAddress', () => {
  it('writes an address without what Markdown reads in it as it is', () => {
    expect(markdownAddress('https://adiutor.dev/requests?page=2#top')).toBe(
      'https://adiutor.dev/requests?page=2#top',
    );
  });

  it('writes & as &amp;, so nothing after it is read as a reference', () => {
    expect(markdownAddress('https://adiutor.dev/a&b&#x40;c')).toBe(
      'https://adiutor.dev/a&amp;b&amp;#x40;c',
    );
  });

  it('puts a backslash before a backslash, a bracket and an angle bracket', () => {
    expect(markdownAddress('https://adiutor.dev/a\\b(c)<d>')).toBe(
      'https://adiutor.dev/a\\\\b\\(c\\)\\<d\\>',
    );
  });

  it('writes whitespace as a reference, which a table cell and a trim keep', () => {
    expect(markdownAddress('https://adiutor.dev/a b\tc\nd e　')).toBe(
      'https://adiutor.dev/a&#x20;b&#x9;c&#xa;d&#xa0;e&#x3000;',
    );
  });

  it('percent-encodes any other control character, as the server renders it', () => {
    expect(markdownAddress('https://adiutor.dev/a\u0000b\vc\u007f')).toBe(
      'https://adiutor.dev/a%00b%0Bc%7F',
    );
  });
});
