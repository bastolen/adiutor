/**
 * @file Tests for the names of a list in a line.
 */
import { describe, expect, it } from 'vitest';

import namesSummary from './names-summary';

/**
 * Words a longer list as the test can read it.
 *
 * @param list - The first names, and how many more.
 * @returns The line.
 */
function more(list: Record<'first' | 'second' | 'third' | 'count', string | number>): string {
  return `${list.first}, ${list.second}, ${list.third} +${list.count}`;
}

describe('namesSummary', () => {
  it('has nothing to say about an empty list', () => {
    expect(namesSummary([], 'en-US', more)).toBeNull();
  });

  it('names up to four, in the reader’s language', () => {
    expect(namesSummary(['Bug', 'Support'], 'en-US', more)).toBe('Bug and Support');
    expect(namesSummary(['Bug', 'Support'], 'nl-NL', more)).toBe('Bug en Support');
    expect(namesSummary(['A', 'B', 'C', 'D'], 'en-US', more)).toBe('A, B, C, and D');
  });

  it('names three of a longer list and counts the rest', () => {
    expect(namesSummary(['A', 'B', 'C', 'D', 'E'], 'en-US', more)).toBe('A, B, C +2');
  });

  it('counts what a first page leaves out', () => {
    expect(namesSummary(['A', 'B', 'C', 'D'], 'en-US', more, 40)).toBe('A, B, C +37');
  });
});
