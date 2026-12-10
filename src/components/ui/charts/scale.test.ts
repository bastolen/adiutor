/** @file Tests for the even value axis that graphs side by side share. */
import { describe, expect, it } from 'vitest';

import { evenScale } from './scale';

describe('evenScale', () => {
  it('rounds the top up to even steps', () => {
    expect(evenScale(7)).toEqual({ top: 8, ticks: [0, 2, 4, 6, 8] });
    expect(evenScale(23)).toEqual({ top: 30, ticks: [0, 10, 20, 30] });
    expect(evenScale(140)).toEqual({ top: 150, ticks: [0, 50, 100, 150] });
  });

  it('keeps a top that is already even', () => {
    expect(evenScale(8)).toEqual({ top: 8, ticks: [0, 2, 4, 6, 8] });
    expect(evenScale(40)).toEqual({ top: 40, ticks: [0, 10, 20, 30, 40] });
  });

  it('counts in whole steps for small numbers', () => {
    expect(evenScale(1)).toEqual({ top: 1, ticks: [0, 1] });
    expect(evenScale(3)).toEqual({ top: 3, ticks: [0, 1, 2, 3] });
    expect(evenScale(0)).toEqual({ top: 1, ticks: [0, 1] });
  });
});
