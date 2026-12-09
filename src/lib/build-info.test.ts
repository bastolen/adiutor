/**
 * @file Tests for the short form of the commit a build was given: the first
 * seven characters of a hash, in lower case, and nothing for anything that
 * isn't one.
 */
import { describe, expect, it } from 'vitest';

import { shortCommit } from './build-info';

describe('shortCommit', () => {
  it('shortens a whole hash to seven characters', () => {
    expect(shortCommit('d1af0a440f2de96aa49f1ce1dd8d6d8a7d0b499a')).toBe('d1af0a4');
  });

  it('takes a hash that is short already, in lower case', () => {
    expect(shortCommit('D1AF0A4')).toBe('d1af0a4');
  });

  it.each([
    ['nothing', undefined],
    ['an empty value', ''],
    ['too few characters', 'd1af0a'],
    ['too many characters', `${'a'.repeat(40)}0`],
    ['a branch name', 'main'],
    ['a hash with spaces', ' d1af0a44 '],
    ['a number', 1234567],
  ])('gives nothing for %s', (_, value) => {
    expect(shortCommit(value)).toBeNull();
  });
});
