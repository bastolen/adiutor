/**
 * @file Tests for blank space as the editor writes and reads it: which
 * paragraphs show nothing, how they're written, read back, and left out
 * where readers never see them.
 */
import type { JSONContent } from '@tiptap/react';
import { describe, expect, it } from 'vitest';

import {
  blankLines,
  isBlank,
  isOneBlankLine,
  withBlankLinesRead,
  withoutBlankEdges,
  withUnwrittenBlanksLeftOut,
} from './editor-blank-lines';

/** A line break. */
const BREAK: JSONContent = { type: 'hardBreak' };

/**
 * A text.
 *
 * @param text - Its words.
 * @returns It, as the editor's JSON.
 */
const words = (text: string): JSONContent => ({ type: 'text', text });

/**
 * A paragraph.
 *
 * @param content - Its words and line breaks, or nothing for an empty one.
 * @returns It, as the editor's JSON.
 */
const paragraph = (...content: JSONContent[]): JSONContent =>
  content.length === 0 ? { type: 'paragraph' } : { type: 'paragraph', content };

describe('isBlank', () => {
  it.each([
    ['nothing', undefined],
    ['no words', []],
    ['spaces and tabs', [words(' \t ')]],
    ['no-break spaces', [words('\u00a0\u00a0')]],
    ['line breaks', [BREAK, BREAK]],
    ['spaces in bold', [{ type: 'text', text: ' ', marks: [{ type: 'bold' }] }]],
    ['spaces and line breaks', [words(' '), BREAK, words('\u00a0')]],
  ])('finds that %s shows nothing', (_what, content) => {
    expect(isBlank(content)).toBe(true);
  });

  it.each([
    ['a word', [words(' a ')]],
    ['a mention', [{ type: 'mention', attrs: { key: 'sam' } }]],
    ['an image', [BREAK, { type: 'image', attrs: { raw: '![a](b)' } }]],
  ])('finds that %s shows something', (_what, content) => {
    expect(isBlank(content)).toBe(false);
  });
});

describe('isOneBlankLine', () => {
  it.each([
    ['an empty paragraph', paragraph(), true],
    ['a paragraph of spaces', paragraph(words('  ')), true],
    ['a paragraph of a line break', paragraph(BREAK), false],
    ['a paragraph of words', paragraph(words('One')), false],
    ['a heading', { type: 'heading', attrs: { level: 2 } }, false],
    ['nothing', undefined, false],
  ])('finds whether %s shows one blank line', (_what, block, one) => {
    expect(isOneBlankLine(block)).toBe(one);
  });
});

describe('blankLines', () => {
  it.each([
    ['no line break', [], '&nbsp;'],
    ['spaces', [words('  ')], '&nbsp;'],
    ['one line break', [BREAK], '&nbsp;  \n&nbsp;'],
    [
      'two line breaks and spaces',
      [words(' '), BREAK, BREAK, words(' ')],
      '&nbsp;  \n&nbsp;  \n&nbsp;',
    ],
  ])('writes a paragraph of %s as a no-break space a line', (_what, content, written) => {
    expect(blankLines(content)).toBe(written);
  });
});

describe('withBlankLinesRead', () => {
  it('reads lines of a no-break space as empty lines, noting the paragraph as written', () => {
    expect(withBlankLinesRead(paragraph(words('\u00a0'), BREAK, words('\u00a0')))).toEqual({
      type: 'paragraph',
      content: [BREAK],
      writtenBlank: true,
    });
  });

  it('reads a paragraph Tiptap read as empty as written', () => {
    expect(withBlankLinesRead({ type: 'paragraph', content: [] })).toEqual({
      type: 'paragraph',
      content: [],
      writtenBlank: true,
    });
  });

  it.each([
    ['words', paragraph(words('\u00a0One'))],
    ['a heading', { type: 'heading', content: [words('\u00a0')] }],
  ])('leaves %s as it is', (_what, block) => {
    expect(withBlankLinesRead(block)).toBe(block);
  });
});

describe('withUnwrittenBlanksLeftOut', () => {
  it('leaves out the empty paragraphs Tiptap made of blank lines, and takes the notes off', () => {
    const read = withUnwrittenBlanksLeftOut({
      type: 'doc',
      content: [
        paragraph(words('One')),
        { type: 'paragraph', content: [] },
        { type: 'paragraph', content: [], writtenBlank: true },
        { type: 'paragraph', content: [BREAK], writtenBlank: true },
        {
          type: 'blockquote',
          content: [{ type: 'paragraph', content: [], writtenBlank: true }],
        },
        paragraph(),
      ],
    });

    expect(read).toEqual({
      type: 'doc',
      content: [
        paragraph(words('One')),
        { type: 'paragraph', content: [] },
        { type: 'paragraph', content: [BREAK] },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [] }] },
      ],
    });
  });
});

describe('withUnwrittenBlanksLeftOut inside blocks', () => {
  it('leaves out the empty paragraphs Tiptap made in quotes, items and tasks, but an item’s first', () => {
    const read = withUnwrittenBlanksLeftOut({
      type: 'doc',
      content: [
        { type: 'blockquote', content: [paragraph(), paragraph(words('One')), paragraph()] },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [] }, paragraph(), paragraph(words('Two'))],
            },
          ],
        },
        { type: 'taskItem', content: [paragraph(words('Three')), paragraph()] },
      ],
    });

    expect(read).toEqual({
      type: 'doc',
      content: [
        { type: 'blockquote', content: [paragraph(words('One'))] },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [] }, paragraph(words('Two'))],
            },
          ],
        },
        { type: 'taskItem', content: [paragraph(words('Three'))] },
      ],
    });
  });

  it('leaves out a quote of nothing, which the server shows nothing of, and keeps a table cell’s paragraph', () => {
    const cell = { type: 'tableCell', content: [paragraph()] };
    const read = withUnwrittenBlanksLeftOut({
      type: 'doc',
      content: [
        { type: 'blockquote', content: [paragraph()] },
        { type: 'blockquote' },
        { type: 'blockquote', content: [{ type: 'paragraph', content: [], writtenBlank: true }] },
        cell,
      ],
    });

    expect(read.content).toEqual([
      { type: 'blockquote', content: [{ type: 'paragraph', content: [] }] },
      cell,
    ]);
  });

  it('counts code of only spaces, which shows its box, as words', () => {
    expect(isBlank([{ type: 'text', text: '   ', marks: [{ type: 'code' }] }])).toBe(false);
  });
});

describe('withoutBlankEdges', () => {
  it('leaves out the blank paragraphs at the start and the end', () => {
    expect(
      withoutBlankEdges({
        type: 'doc',
        content: [
          paragraph(),
          paragraph(BREAK),
          paragraph(words('One')),
          paragraph(),
          paragraph(words('Two')),
          paragraph(words(' ')),
        ],
      }),
    ).toEqual({
      type: 'doc',
      content: [paragraph(words('One')), paragraph(), paragraph(words('Two'))],
    });
  });

  it('gives back a document without blank edges as it is, and one of only blank paragraphs empty', () => {
    const doc = { type: 'doc', content: [paragraph(words('One'))] };

    expect(withoutBlankEdges(doc)).toBe(doc);
    expect(withoutBlankEdges({ type: 'doc', content: [paragraph(), paragraph()] })).toEqual({
      type: 'doc',
      content: [],
    });
  });
});
