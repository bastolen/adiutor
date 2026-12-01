/**
 * @file Tests for reading character references as the server does, in a
 * text's words and in a link's address.
 */
import { describe, expect, it } from 'vitest';

import { asNumericReferences, referenceAt, withReferencesRead } from './editor-references';

describe('referenceAt', () => {
  it('reads a named or numeric reference at the start of a text, as micromark does', () => {
    expect(referenceAt('&eacute; and more')).toEqual({ written: '&eacute;', character: '\u00e9' });
    expect(referenceAt('&#x40;sam')).toEqual({ written: '&#x40;', character: '@' });
    expect(referenceAt('&#128;')).toEqual({ written: '&#128;', character: '\ufffd' });
  });

  it('finds none where a text starts with no reference', () => {
    expect(referenceAt('&T and more')).toBeNull();
    expect(referenceAt('&adiutor; and more')).toBeNull();
    expect(referenceAt('&amp')).toBeNull();
    expect(referenceAt('see &amp;')).toBeNull();
  });
});

describe('asNumericReferences', () => {
  it('writes each character as a hexadecimal reference, a pair of halves as one', () => {
    expect(asNumericReferences('\u00e9&')).toBe('&#xe9;&#x26;');
    expect(asNumericReferences('\u{1f600}')).toBe('&#x1f600;');
  });
});

describe('withReferencesRead', () => {
  it('reads numeric references in decimal and hexadecimal', () => {
    expect(withReferencesRead('http://a.b&#64;adiutor.dev/x')).toBe('http://a.b@adiutor.dev/x');
    expect(withReferencesRead('http://a.b&#x40;adiutor.dev/x')).toBe('http://a.b@adiutor.dev/x');
    expect(withReferencesRead('http://a.b&#X40;adiutor.dev/x')).toBe('http://a.b@adiutor.dev/x');
  });

  it('reads named references', () => {
    expect(withReferencesRead('https://adiutor.dev/a&amp;b')).toBe('https://adiutor.dev/a&b');
    expect(withReferencesRead('http://a.b&commat;adiutor.dev')).toBe('http://a.b@adiutor.dev');
  });

  it('reads a number that stands for no character as the replacement character, as the server does', () => {
    expect(withReferencesRead('https://adiutor.dev/&#0;')).toBe('https://adiutor.dev/�');
  });

  it('keeps what isn’t a reference as it was written', () => {
    expect(withReferencesRead('https://adiutor.dev/a&amp')).toBe('https://adiutor.dev/a&amp');
    expect(withReferencesRead('https://adiutor.dev/a&adiutor;b')).toBe(
      'https://adiutor.dev/a&adiutor;b',
    );
    expect(withReferencesRead('https://adiutor.dev/a&#12345678;')).toBe(
      'https://adiutor.dev/a&#12345678;',
    );
    expect(withReferencesRead('https://adiutor.dev/a&;b')).toBe('https://adiutor.dev/a&;b');
  });

  it('reads each reference once, never what one stands for', () => {
    expect(withReferencesRead('https://adiutor.dev/&amp;amp;')).toBe('https://adiutor.dev/&amp;');
  });
});
