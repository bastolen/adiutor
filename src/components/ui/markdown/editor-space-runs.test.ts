/**
 * @file Tests for handing long runs of spaces to Tiptap's Markdown writer:
 * formatted texts cut after their runs.
 */
import type { JSONContent } from '@tiptap/react';
import { describe, expect, it } from 'vitest';

import withSpaceRunsApart from './editor-space-runs';

/** Bold. */
const BOLD = [{ type: 'bold' }];

/**
 * A paragraph.
 *
 * @param content - Its words.
 * @returns It, as the editor's JSON.
 */
const paragraph = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });

describe('withSpaceRunsApart', () => {
  it('cuts a formatted text after each long run of spaces that words follow', () => {
    const run = ' \t'.repeat(50);

    expect(
      withSpaceRunsApart(
        paragraph({ type: 'text', text: `${run}One${run} two  three${run}`, marks: BOLD }),
      ),
    ).toEqual(
      paragraph(
        { type: 'text', text: run, marks: BOLD },
        { type: 'text', text: `One${run} `, marks: BOLD },
        { type: 'text', text: `two  three${run}`, marks: BOLD },
      ),
    );
  });

  it('counts no-break spaces and line ends as spaces, as Tiptap’s writer does', () => {
    const run = '\u00a0\n'.repeat(50);

    expect(
      withSpaceRunsApart(paragraph({ type: 'text', text: `One${run}two`, marks: BOLD })),
    ).toEqual(
      paragraph(
        { type: 'text', text: `One${run}`, marks: BOLD },
        { type: 'text', text: 'two', marks: BOLD },
      ),
    );
  });

  it('leaves a text without formatting, and one with short runs, as they are', () => {
    const plain: JSONContent = { type: 'text', text: `One${' '.repeat(200)}two` };
    const short: JSONContent = {
      type: 'text',
      text: `One${' '.repeat(99)}two  three`,
      marks: BOLD,
    };

    expect(withSpaceRunsApart(paragraph(plain, short))).toEqual(paragraph(plain, short));
  });

  it('leaves a table’s cell’s spaces as they are, which the editor’s table writer keeps', () => {
    const cell: JSONContent = {
      type: 'tableCell',
      content: [paragraph({ type: 'text', text: '  One \t\t two' })],
    };

    expect(withSpaceRunsApart(cell)).toEqual(cell);
  });

  it('leaves a block without content as it is', () => {
    const rule: JSONContent = { type: 'horizontalRule' };

    expect(withSpaceRunsApart(rule)).toBe(rule);
  });
});
