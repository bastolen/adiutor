/**
 * @file Tests for the values a tag can have: its tones and the key a new
 * tag gets from its name.
 */
import { describe, expect, it } from 'vitest';

import { DEFAULT_TAG_TONE, isTagKey, isTagTone, TAG_TONES, tagKeyFromName } from './tags';

describe('tag tones', () => {
  it('are six, grey by default', () => {
    expect(TAG_TONES).toEqual(['grey', 'blue', 'green', 'yellow', 'red', 'purple']);
    expect(isTagTone(DEFAULT_TAG_TONE)).toBe(true);
  });

  it.each([['danger'], ['Grey'], [''], [null], [3]])('refuse %j', (value) => {
    expect(isTagTone(value)).toBe(false);
  });
});

describe('the key a new tag gets from its name', () => {
  it.each([
    ['Billing', 'billing'],
    ['Urgent fix', 'urgent_fix'],
    ['Café', 'cafe'],
    ['🏷️', 'tag'],
  ])('makes %j into %s', (name, key) => {
    const made = tagKeyFromName(name, () => false);
    expect(made).toBe(key);
    expect(isTagKey(made)).toBe(true);
  });

  it('adds a number when the key is taken, also by an archived tag', () => {
    const taken = new Set(['billing', 'billing_2']);
    expect(tagKeyFromName('Billing', (key) => taken.has(key))).toBe('billing_3');
  });

  it.each([['Billing'], ['bil-ling'], [''], ['a'.repeat(41)], [7]])(
    'refuses %j as a key',
    (value) => {
      expect(isTagKey(value)).toBe(false);
    },
  );
});
