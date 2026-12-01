/**
 * @file Tests for keeping headings and table cells on one line, as Markdown
 * writes them.
 */
import { describe, expect, it } from 'vitest';

import { onOneLine, withBlocksOnOneLine } from './editor-one-line';

/** A line break. */
const BREAK = { type: 'hardBreak' };

/**
 * A paragraph of words.
 *
 * @param text - Its words.
 * @returns The paragraph, as the editor's JSON.
 */
const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('onOneLine', () => {
  it('makes a heading’s line breaks spaces, keeping their formatting', () => {
    expect(
      onOneLine({
        type: 'heading',
        attrs: { level: 2 },
        content: [
          { type: 'text', text: 'Steps' },
          { ...BREAK, marks: [{ type: 'bold' }] },
          { type: 'text', text: 'to follow' },
        ],
      }),
    ).toEqual({
      type: 'heading',
      attrs: { level: 2 },
      content: [
        { type: 'text', text: 'Steps' },
        { type: 'text', text: ' ', marks: [{ type: 'bold' }] },
        { type: 'text', text: 'to follow' },
      ],
    });
  });

  it('joins a cell’s paragraphs, lists and code into one paragraph, with spaces', () => {
    expect(
      onOneLine({
        type: 'tableCell',
        attrs: { align: 'right' },
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Open' }, BREAK, { type: 'text', text: 'it' }],
          },
          { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph('then')] }] },
          { type: 'codeBlock', content: [{ type: 'text', text: 'pnpm\ntest' }] },
        ],
      }),
    ).toEqual({
      type: 'tableCell',
      attrs: { align: 'right' },
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Open' },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'it' },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'then' },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'pnpm test', marks: [{ type: 'code' }] },
          ],
        },
      ],
    });
  });

  it('makes a line’s end in a text a space, as a block of code pasted into a sentence leaves it', () => {
    expect(
      onOneLine({
        type: 'heading',
        content: [{ type: 'text', text: 'One\nTwo', marks: [{ type: 'code' }] }],
      }),
    ).toEqual({
      type: 'heading',
      content: [{ type: 'text', text: 'One Two', marks: [{ type: 'code' }] }],
    });
  });

  it('leaves an empty cell one empty paragraph', () => {
    expect(
      onOneLine({ type: 'tableHeader', content: [{ type: 'paragraph' }, { type: 'codeBlock' }] }),
    ).toEqual({
      type: 'tableHeader',
      content: [{ type: 'paragraph' }],
    });
  });

  it('gives back any other block as it is', () => {
    const block = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'One' }, BREAK, { type: 'text', text: 'Two' }],
    };

    expect(onOneLine(block)).toBe(block);
  });
});

describe('withBlocksOnOneLine', () => {
  it('puts the headings and cells of a document on one line, and nothing else', () => {
    const lines = {
      type: 'paragraph',
      content: [{ type: 'text', text: 'One' }, BREAK, { type: 'text', text: 'Two' }],
    };

    expect(
      withBlocksOnOneLine({
        type: 'doc',
        content: [
          lines,
          {
            type: 'heading',
            content: [{ type: 'text', text: 'A' }, BREAK, { type: 'text', text: 'B' }],
          },
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [{ type: 'tableCell', content: [paragraph('x'), paragraph('y')] }],
              },
            ],
          },
        ],
      }),
    ).toEqual({
      type: 'doc',
      content: [
        lines,
        {
          type: 'heading',
          content: [
            { type: 'text', text: 'A' },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'B' },
          ],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [
                    {
                      type: 'paragraph',
                      content: [
                        { type: 'text', text: 'x' },
                        { type: 'text', text: ' ' },
                        { type: 'text', text: 'y' },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
  });
});
