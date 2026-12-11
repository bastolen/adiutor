/**
 * @file Unit tests for a rating's stars (decision 0078): which values are
 * stars, and reading them from text.
 */
import { describe, expect, it } from 'vitest';

import { isRatingStars, MOST_STARS, parseRatingStars, RATING_STARS } from './ratings';

describe('rating stars', () => {
  it('are one to five, the most being five', () => {
    expect(RATING_STARS).toEqual([1, 2, 3, 4, 5]);
    expect(MOST_STARS).toBe(5);
    expect(isRatingStars(3)).toBe(true);
    for (const value of [0, 6, 2.5, '3', null, Number.NaN]) {
      expect(isRatingStars(value)).toBe(false);
    }
  });

  it('are read from text only when it’s exactly one of them', () => {
    expect(parseRatingStars('4')).toBe(4);
    for (const value of ['0', '6', ' 4', '4 ', '04', '4.0', '', null, undefined]) {
      expect(parseRatingStars(value)).toBeNull();
    }
  });
});
