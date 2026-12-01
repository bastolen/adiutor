/**
 * @file Tests for keeping a table in the editor as the grid Markdown writes.
 */
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Editor, type JSONContent } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';

import { editorExtensions } from './editor-extensions';
import asMarkdownGrid from './editor-tables';

/** The editors made by a test, to take down after it. */
const editors: Editor[] = [];

afterEach(() => {
  editors.splice(0).forEach((editor) => editor.destroy());
});

/**
 * A table's cell.
 *
 * @param type - A header cell or a cell.
 * @param text - Its words.
 * @param attrs - Its attributes.
 * @returns It, as the editor's JSON.
 */
const cell = (type: string, text: string, attrs: Record<string, unknown> = {}): JSONContent => ({
  type,
  attrs,
  content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
});

/**
 * A document holding one table, as the editor's schema makes it, without
 * anything having made it a grid yet.
 *
 * @param rows - The table's rows, each its cells.
 * @returns The document.
 */
function tableDoc(rows: JSONContent[][]): ProseMirrorNode {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions({
      /**
       * Labels an image.
       *
       * @returns The label.
       */
      image: () => 'Image',
      /**
       * Names a task's checkbox.
       *
       * @returns The name.
       */
      task: () => 'Task',
      code: 'Code',
    }),
  });
  editors.push(editor);
  return editor.schema.nodeFromJSON({
    type: 'doc',
    content: [{ type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) }],
  });
}

/**
 * A table's grid: each row's cells, by kind and words.
 *
 * @param doc - The document with the table first.
 * @returns Each row, as `th:words` or `td:words` for each cell.
 */
function gridOf(doc: ProseMirrorNode): string[][] {
  const rows: string[][] = [];
  doc.firstChild?.forEach((row) => {
    const cells: string[] = [];
    row.forEach((node) => {
      cells.push(`${node.type.name === 'tableHeader' ? 'th' : 'td'}:${node.textContent}`);
    });
    rows.push(cells);
  });
  return rows;
}

/**
 * Makes the document's table the grid Markdown writes.
 *
 * @param doc - The document.
 * @param cursor - Where the cursor is, if anywhere.
 * @returns The document after, and where the cursor went.
 */
function asGrid(doc: ProseMirrorNode, cursor?: number) {
  const state = EditorState.create({
    doc,
    ...(cursor === undefined ? {} : { selection: TextSelection.create(doc, cursor) }),
  });
  const { tr } = state;
  asMarkdownGrid(tr, 0);
  return { doc: tr.doc, cursor: tr.selection.head, steps: tr.steps.length };
}

describe('asMarkdownGrid', () => {
  it('splits a cell over columns and rows into one cell for each place, its words in the first', () => {
    const { doc } = asGrid(
      tableDoc([
        [cell('tableHeader', 'A'), cell('tableHeader', 'B'), cell('tableHeader', 'C')],
        [cell('tableCell', 'big', { colspan: 2, rowspan: 2 }), cell('tableCell', 'b')],
        [cell('tableCell', 'c')],
      ]),
    );

    expect(gridOf(doc)).toEqual([
      ['th:A', 'th:B', 'th:C'],
      ['td:big', 'td:', 'td:b'],
      ['td:', 'td:', 'td:c'],
    ]);
    doc.descendants((node) => {
      expect(node.attrs.colspan ?? 1).toBe(1);
      expect(node.attrs.rowspan ?? 1).toBe(1);
      return true;
    });
  });

  it('gives the places a cell spanned its look', () => {
    const { doc } = asGrid(
      tableDoc([
        [cell('tableHeader', 'Steps', { colspan: 2, align: 'center' })],
        [cell('tableCell', 'Open'), cell('tableCell', 'Close')],
      ]),
    );

    expect(doc.firstChild?.firstChild?.child(1).attrs.align).toBe('center');
  });

  it('counts a span of 0 as 1 and fills out short rows', () => {
    const { doc } = asGrid(
      tableDoc([
        [cell('tableHeader', 'A', { colspan: 0 }), cell('tableHeader', 'B')],
        [cell('tableCell', '1'), cell('tableCell', '2'), cell('tableCell', '3')],
      ]),
    );

    expect(gridOf(doc)).toEqual([
      ['th:A', 'th:B', 'th:'],
      ['td:1', 'td:2', 'td:3'],
    ]);
  });

  it('spans no further than the last row', () => {
    const { doc } = asGrid(
      tableDoc([
        [cell('tableHeader', 'A'), cell('tableHeader', 'B')],
        [cell('tableCell', 'x', { rowspan: 5 }), cell('tableCell', '1')],
      ]),
    );

    expect(gridOf(doc)).toEqual([
      ['th:A', 'th:B'],
      ['td:x', 'td:1'],
    ]);
  });

  it('makes the first row the header and the others plain cells', () => {
    const { doc } = asGrid(
      tableDoc([
        [cell('tableCell', 'Step'), cell('tableHeader', 'Who')],
        [cell('tableHeader', 'Open'), cell('tableCell', 'Sam')],
      ]),
    );

    expect(gridOf(doc)).toEqual([
      ['th:Step', 'th:Who'],
      ['td:Open', 'td:Sam'],
    ]);
  });

  it('leaves a table that is a grid already as it is', () => {
    expect(
      asGrid(
        tableDoc([
          [cell('tableHeader', 'A'), cell('tableHeader', 'B')],
          [cell('tableCell', '1'), cell('tableCell', '2')],
        ]),
      ).steps,
    ).toBe(0);
  });

  it('keeps the cursor at its place in its cell', () => {
    const doc = tableDoc([
      [cell('tableHeader', 'A'), cell('tableHeader', 'B')],
      [cell('tableCell', 'x', { rowspan: 2 }), cell('tableCell', 'Sam')],
      [cell('tableCell', 'Kim')],
    ]);
    let at = 0;
    doc.descendants((node, position) => {
      if (node.isText && node.text === 'Kim') {
        at = position + 2;
      }
    });

    const after = asGrid(doc, at);

    expect(after.doc.resolve(after.cursor).parent.textContent).toBe('Kim');
    expect(after.doc.resolve(after.cursor).parentOffset).toBe(2);
  });
});
