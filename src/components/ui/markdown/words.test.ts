/**
 * @file Tests for the words of a Markdown text without its formatting.
 */
import { describe, expect, it } from 'vitest';

import { MAX_EMPHASIS_RUNS } from './tree';
import wordsOfMarkdown from './words';

describe('wordsOfMarkdown', () => {
  it('keeps the text, the code and the images’ descriptions, never an address', () => {
    expect(
      wordsOfMarkdown(
        '# Title\n\nSome *text* and [a link](https://adiutor.dev) ![a picture](x.png)',
      ),
    ).toBe(' Title Some text and a link a picture');
  });

  it('sets blocks apart, so their words don’t run together', () => {
    expect(wordsOfMarkdown('One\n\nTwo\n\n- Three\n- Four').replace(/\s+/g, ' ').trim()).toBe(
      'One Two Three Four',
    );
  });

  it('keeps HTML as text, as the page shows it', () => {
    expect(wordsOfMarkdown('<b>bold</b>').trim()).toBe('<b>bold</b>');
  });

  it('takes a text too costly to read as it was written', () => {
    const costly = '*a* '.repeat(MAX_EMPHASIS_RUNS + 1);
    expect(wordsOfMarkdown(costly)).toBe(costly);
  });
});
