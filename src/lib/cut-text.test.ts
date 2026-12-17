/**
 * @file Tests for cutting a text with a mark (`cut-text.ts`).
 */
import { describe, expect, it } from 'vitest';

import { CUT_MARK, cutText } from './cut-text';

describe('cutText', () => {
  it('leaves a text that fits as it is', () => {
    expect(cutText('column "parent_id" does not exist', 40)).toBe(
      'column "parent_id" does not exist',
    );
    expect(cutText('12345', 5)).toBe('12345');
  });

  it('cuts a longer text within the length and marks it', () => {
    expect(cutText('123456', 5)).toBe(`1234${CUT_MARK}`);
    expect(cutText('x'.repeat(900), 500)).toBe(`${'x'.repeat(499)}${CUT_MARK}`);
  });

  it('drops a space just before the mark', () => {
    expect(cutText('Failed to load the page', 11)).toBe(`Failed to${CUT_MARK}`);
  });
});
