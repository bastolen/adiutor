/**
 * @file Tests for the values a tag can have: its tones, the key a new
 * tag gets from its name, and the `tags` parameter of a list of requests.
 */
import { describe, expect, it } from 'vitest';

import { MAX_TAG_FILTER } from '../input-rules';
import {
  DEFAULT_TAG_TONE,
  isTagKey,
  isTagTone,
  parseTagFilter,
  TAG_FILTER_MAX_LENGTH,
  TAG_KEY_MAX_LENGTH,
  TAG_TONES,
  tagFilterParam,
  tagKeyFromName,
} from './tags';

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

describe('the tags parameter of a list of requests', () => {
  it('reads the well-formed keys, once each and sorted', () => {
    expect(parseTagFilter('urgent,billing,urgent,Billing,,a b,%')).toEqual(['billing', 'urgent']);
  });

  it('reads only as much of the parameter as a full filter takes', () => {
    const longest = 'k'.repeat(TAG_KEY_MAX_LENGTH);
    expect(TAG_FILTER_MAX_LENGTH).toBe(MAX_TAG_FILTER * (TAG_KEY_MAX_LENGTH + 1));
    // Junk past the cap is never split; a key the cap cuts through is dropped, not shortened.
    expect(parseTagFilter(`billing,${'x'.repeat(TAG_FILTER_MAX_LENGTH)},urgent`)).toEqual([
      'billing',
    ]);
    expect(parseTagFilter(`${'a,'.repeat(TAG_FILTER_MAX_LENGTH)}urgent`)).toEqual(['a']);
    const full = ['a', 'b', 'c', 'd', 'e'].map((first) => `${first}${longest.slice(1)}`);
    expect(parseTagFilter(full.join(','))).toEqual(full);
    expect(parseTagFilter(`${full.join(',')},${longest}`)).toEqual(full);
  });

  it('reads nothing from no parameter', () => {
    expect(parseTagFilter(undefined)).toEqual([]);
    expect(parseTagFilter('')).toEqual([]);
  });

  it('drops the keys no tag has', () => {
    expect(parseTagFilter('billing,gone,urgent', (key) => key !== 'gone')).toEqual([
      'billing',
      'urgent',
    ]);
  });

  it('keeps at most the most a list is filtered by, the first in order', () => {
    expect(parseTagFilter('g,f,e,d,c,b,a')).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].slice(0, MAX_TAG_FILTER),
    );
  });

  it('writes the keys sorted, once each, or no parameter for none', () => {
    expect(tagFilterParam(['urgent', 'billing', 'urgent'])).toBe('billing,urgent');
    expect(tagFilterParam([])).toBeUndefined();
    expect(parseTagFilter(tagFilterParam(['b', 'a']))).toEqual(['a', 'b']);
  });
});
