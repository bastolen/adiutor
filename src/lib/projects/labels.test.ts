/**
 * @file Tests for the values a project's label can have: its tones and the
 * key a new label gets from its name, both a tag's.
 */
import { describe, expect, it } from 'vitest';

import { MAX_LABEL_FILTER } from '../input-rules';
import { TAG_TONES } from '../requests';
import {
  DEFAULT_LABEL_TONE,
  isLabelKey,
  isLabelTone,
  LABEL_KEY_PATTERN,
  LABEL_TONES,
  labelFilterParam,
  labelKeyFromName,
  parseLabelFilter,
} from './labels';

describe('label tones', () => {
  it('are a tag’s, grey by default', () => {
    expect(LABEL_TONES).toEqual(TAG_TONES);
    expect(DEFAULT_LABEL_TONE).toBe('grey');
    expect(LABEL_TONES.every(isLabelTone)).toBe(true);
  });

  it.each([['danger'], ['Blue'], [''], [null], [3]])('refuse %j', (value) => {
    expect(isLabelTone(value)).toBe(false);
  });
});

describe('the key a new label gets from its name', () => {
  it.each([
    ['Design', 'design'],
    ['Needs review', 'needs_review'],
    ['Café menu', 'cafe_menu'],
    ['🏷️', 'tag'],
  ])('makes %j into %s', (name, key) => {
    const made = labelKeyFromName(name, () => false);
    expect(made).toBe(key);
    expect(isLabelKey(made)).toBe(true);
    expect(LABEL_KEY_PATTERN.test(made)).toBe(true);
  });

  it('adds a number when the project has the key already, also for an archived label', () => {
    const taken = new Set(['design', 'design_2']);
    expect(labelKeyFromName('Design', (key) => taken.has(key))).toBe('design_3');
  });

  it.each([['Design'], ['de-sign'], [''], ['a'.repeat(41)], [7]])(
    'refuses %j as a key',
    (value) => {
      expect(isLabelKey(value)).toBe(false);
    },
  );
});

describe('the labels filter of a list of tasks', () => {
  it('reads well-formed keys once each, sorted, and writes them back', () => {
    const keys = parseLabelFilter('urgent,design,design,Bad-Key');
    expect(keys).toEqual(['design', 'urgent']);
    expect(labelFilterParam(keys)).toBe('design,urgent');
  });

  it('keeps only the keys the project has', () => {
    expect(parseLabelFilter('design,gone', (key) => key === 'design')).toEqual(['design']);
  });

  it(`takes at most ${MAX_LABEL_FILTER} keys`, () => {
    const many = Array.from({ length: MAX_LABEL_FILTER + 2 }, (_, index) => `label_${index}`);
    expect(parseLabelFilter(many.join(','))).toHaveLength(MAX_LABEL_FILTER);
  });

  it('writes no parameter for no keys', () => {
    expect(parseLabelFilter(undefined)).toEqual([]);
    expect(labelFilterParam([])).toBeUndefined();
  });
});
