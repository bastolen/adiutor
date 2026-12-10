/**
 * @file Tests for keeping a table in the editor as the grid Markdown writes,
 * writing it, reading the no-break spaces at its cells' ends, and finding
 * where one starts among a paragraph's lines.
 */
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { Editor, type JSONContent, type MarkdownRendererHelpers } from '@tiptap/react';
import { afterEach, describe, expect, it } from 'vitest';

import cpuTimeOf from '../../../../tests/cpu-time';
import { editorExtensions } from './editor-extensions';
import asMarkdownGrid, {
  tableStartIn,
  withCellEdgeSpacesAsReferences,
  writtenTable,
} from './editor-tables';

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

describe('writtenTable', () => {
  /**
   * Writer helpers that write a cell's paragraph as its words.
   *
   * @returns The helpers.
   */
  const helpers = (): MarkdownRendererHelpers => ({
    /**
     * Writes nodes as their words.
     *
     * @param nodes - The nodes.
     * @returns Their words.
     */
    renderChildren: (nodes) =>
      (Array.isArray(nodes) ? nodes : [nodes])
        .flatMap((node) => node.content ?? [])
        .map((node) => node.text ?? '')
        .join(''),
    /**
     * Indents a line.
     *
     * @param text - The line.
     * @returns It.
     */
    indent: (text) => text,
    /**
     * Puts a block's prefix before it.
     *
     * @param prefix - The prefix.
     * @param text - The block.
     * @returns Both.
     */
    wrapInBlock: (prefix, text) => prefix + text,
  });

  it('writes a table as Tiptap does, its cells’ runs of spaces and `|` kept', () => {
    const table: JSONContent = {
      type: 'table',
      content: [
        {
          type: 'tableRow',
          content: [cell('tableHeader', 'Name'), cell('tableHeader', 'Role', { align: 'right' })],
        },
        { type: 'tableRow', content: [cell('tableCell', 'Sam  Lee'), cell('tableCell', 'a | b')] },
      ],
    };

    expect(writtenTable(table, helpers())).toBe(
      '\n| Name     | Role   |\n| -------- | ------: |\n| Sam  Lee | a \\| b |\n',
    );
  });

  it('writes an empty header row above a table without header cells, and nothing for no table', () => {
    const table: JSONContent = {
      type: 'table',
      content: [{ type: 'tableRow', content: [cell('tableCell', 'One')] }],
    };

    expect(writtenTable(table, helpers())).toBe('\n|     |\n| --- |\n| One |\n');
    expect(writtenTable({ type: 'table', content: [] }, helpers())).toBe('');
  });
});

describe('tableStartIn', () => {
  it.each([
    ['a header and a delimiter row of one cell', 'a\n| - |', 0],
    ['a header and a delimiter row of two', 'a | b\n|-|-|', 0],
    ['a delimiter row without pipes at its ends', 'a | b\n:- | -:', 0],
    ['a table under the paragraph’s first line', 'x\na\n| :- |', 2],
    ['a table under a delimiter row that matches no header', 'a | b\n| - |\nc\n| - |\nd', 12],
    ['an escaped pipe in the header, which is no cell’s end', 'a \\| b\n| - |', 0],
    ['an escaped backslash before a pipe, which ends a cell', 'a \\\\| b\n| - | - |', 0],
    ['an escaped backslash before the header’s last pipe', '| a \\\\|\n| - |', 0],
    ['a delimiter row with a colon and no pipe', 'a\n:-', 0],
  ])('finds %s', (_what, lines, at) => {
    expect(tableStartIn(lines)).toBe(at);
  });

  it.each([
    ['a delimiter row under a header with other cells', 'a | b\n| - |'],
    ['a pipe in code, which still ends a cell', '`a | b`\n| - |'],
    ['a delimiter row on the first line', '| - |'],
    ['cells without dashes', 'a\n|  |'],
    ['dashes without a pipe', 'a\n---'],
    ['a delimiter row indented as code', 'a\n    | - |'],
    ['a header indented as code', 'x\n    a\n| - |'],
  ])('finds none for %s', (_what, lines) => {
    expect(tableStartIn(lines)).toBe(-1);
  });
});

describe('withCellEdgeSpacesAsReferences', () => {
  it.each([
    ['at a cell’s start and end', '| \u00a0a\u00a0 | b |', '| &#xa0;a&#XA0; | b |'],
    ['of another kind', '| a\u3000 | \u2003b |', '| a&#X3000; | &#x2003;b |'],
    ['among the spaces at a cell’s end', '| a \u00a0  |', '| a &#XA0;  |'],
    ['in a cell of only them', '| a | \u00a0 |', '| a | &#xa0; |'],
    ['in a row of only them, without pipes', '| a |\n| - |\n\u00a0', '| a |\n| - |\n&#xa0;'],
    ['before an escaped pipe, which ends no cell', '| a\\|\u00a0 |', '| a\\|&#XA0; |'],
  ])('writes the no-break spaces %s as references', (_what, table, read) => {
    expect(withCellEdgeSpacesAsReferences(table).table).toBe(read);
  });

  it('leaves a no-break space inside a cell’s words, and a table without one, as they are', () => {
    expect(withCellEdgeSpacesAsReferences('| a\u00a0b | `\u00a0` |').table).toBe(
      '| a\u00a0b | `\u00a0` |',
    );
    expect(withCellEdgeSpacesAsReferences('| a |\n| - |').table).toBe('| a |\n| - |');
  });

  it('tells where a cell’s words end, before the references for the spaces after them', () => {
    const { wordsEnd } = withCellEdgeSpacesAsReferences('| www.adiutor.dev\u00a0 \u00a0 |');

    expect(wordsEnd('www.adiutor.dev&#XA0; &#XA0;')).toBe(15);
    expect(wordsEnd('&#xa0;a')).toBe(7);
  });

  it('reads every reference with the words when the table holds one of the reader’s form', () => {
    const read = withCellEdgeSpacesAsReferences('| a\u00a0 | &#XA0; |');

    expect(read.table).toBe('| a&#xa0; | &#XA0; |');
    expect(read.wordsEnd('a&#xa0;')).toBe(7);
  });

  it('reads a cell with a long run of spaces in its words in time with its length', () => {
    const row = `| a${' '.repeat(40_000)}b |`;

    const { result: read, ms } = cpuTimeOf(() => withCellEdgeSpacesAsReferences(row));
    expect(read.table).toBe(row);
    expect(ms).toBeLessThan(1000);
  });
});
