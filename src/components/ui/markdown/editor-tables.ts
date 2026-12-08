/**
 * @file A table kept in the editor as Markdown writes it, so the editor
 * shows the grid readers get. A Markdown table is a grid: its first row is
 * the header and every other row holds plain cells, no cell spans columns
 * or rows, and a short row is filled out with empty cells. A table pasted
 * from a document or a page may hold cells that span (Tiptap wrote one over
 * two columns with an extra empty column, and the rows under one over two
 * rows with their cells moved to the left), header cells outside the first
 * row (written as plain cells), or no header cells at all (written with an
 * empty header row above it). So the editor makes the table that grid in
 * the step that brought it (`oneLineBlocks` in `editor-extensions.ts`).
 * It's written as Tiptap writes a table, but with each cell's spaces as the
 * editor shows them ({@link writtenTable}), and where one starts among a
 * paragraph's lines is read as GFM reads it ({@link tableStartIn}).
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { Attrs, Node as ProseMirrorNode, NodeType } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import type { JSONContent, MarkdownRendererHelpers } from '@tiptap/react';

import { endsInAddress } from './editor-address-ends';

/** The most columns one cell is taken to span, as a browser takes a `colspan`. */
const MOST_COLUMNS_SPANNED = 1000;

/**
 * How many columns or rows a cell spans, as a browser counts them: a whole
 * number from 1 (anything else, 0 too, is 1) up to a limit.
 *
 * @param value - The cell's `colspan` or `rowspan`.
 * @param most - The most it may span.
 * @returns How many it spans.
 */
function spanOf(value: unknown, most: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 1
    ? Math.min(value, most)
    : 1;
}

/** A place in a table's grid that a cell of its own has to fill: one its spanning cell covers, or one a short row lacks. */
interface EmptyPlace {
  /** The cell that spans over it, whose look it takes, or nothing when the row was short. */
  from: ProseMirrorNode | null;
  /** How many columns into that cell it is. */
  column: number;
}

/** A cell that stays in its row, at its place in the grid. */
interface KeptCell {
  /** The cell. */
  cell: ProseMirrorNode;
  /** Where it starts in the document. */
  position: number;
}

/**
 * A cell's attributes as one place of the grid: one column and one row,
 * and of a width it had over several columns only that column's.
 *
 * @param attrs - The cell's attributes.
 * @param column - How many columns into the cell the place is.
 * @returns The attributes.
 */
function onePlace(attrs: Attrs, column: number): Attrs {
  const widths: unknown = attrs.colwidth;
  const width: unknown = Array.isArray(widths) ? widths[column] : undefined;
  return {
    ...attrs,
    colspan: 1,
    rowspan: 1,
    colwidth: typeof width === 'number' ? [width] : null,
  };
}

/**
 * Whether a cell already is what its place in the grid asks: of the kind
 * of its row, over one column and one row.
 *
 * @param cell - The cell.
 * @param kind - The kind of cell its row holds.
 * @returns Whether it is.
 */
function fitsItsPlace(cell: ProseMirrorNode, kind: NodeType): boolean {
  return cell.type === kind && cell.attrs.colspan === 1 && cell.attrs.rowspan === 1;
}

/**
 * Makes a table the grid Markdown writes, in the step being made: every
 * cell over one column and one row, the places a cell spanned over filled
 * with empty cells of its look (its words stay in its first place), short
 * rows filled out at their end, header cells in the first row and plain
 * cells below it. The table is read once, as a browser lays out a table
 * (a span of 0 or less counts as 1, and a cell spans no further than the
 * table's last row), and changed with a step for each cell that's added or
 * changed, from its last place to its first, so every place in the cells
 * (the cursor's among them) is kept.
 *
 * @param tr - The step being made.
 * @param position - Where the table starts in that step's document.
 */
export default function asMarkdownGrid(tr: Transaction, position: number) {
  const table = tr.doc.nodeAt(position);
  if (table === null || table.childCount === 0) {
    return;
  }
  const { tableHeader, tableCell } = table.type.schema.nodes;
  if (tableHeader === undefined || tableCell === undefined) {
    return;
  }
  const rowCount = table.childCount;
  const taken: boolean[][] = Array.from({ length: rowCount }, () => []);
  const kept: Map<number, KeptCell>[] = Array.from({ length: rowCount }, () => new Map());
  const spannedOver: Map<number, EmptyPlace>[] = Array.from({ length: rowCount }, () => new Map());
  const rowStarts: number[] = [];
  let rowStart = position + 1;
  table.forEach((row, _offset, rowIndex) => {
    rowStarts.push(rowStart);
    const taking = taken[rowIndex] ?? [];
    let column = 0;
    row.forEach((cell, cellOffset) => {
      while (taking[column] === true) {
        column += 1;
      }
      const columns = spanOf(cell.attrs.colspan, MOST_COLUMNS_SPANNED);
      const rows = spanOf(cell.attrs.rowspan, rowCount - rowIndex);
      kept[rowIndex]?.set(column, { cell, position: rowStart + 1 + cellOffset });
      for (let down = 0; down < rows; down += 1) {
        for (let across = 0; across < columns; across += 1) {
          const place = column + across;
          const takingThere = taken[rowIndex + down];
          if (takingThere !== undefined) {
            takingThere[place] = true;
          }
          if (down > 0 || across > 0) {
            spannedOver[rowIndex + down]?.set(place, { from: cell, column: across });
          }
        }
      }
      column += columns;
    });
    rowStart += row.nodeSize;
  });
  const width = Math.max(...taken.map((row) => row.length));
  // From the last row to the first, and in each from its last place to its first, so the places
  // still to change keep where they are.
  for (let rowIndex = rowCount - 1; rowIndex >= 0; rowIndex -= 1) {
    const row = table.child(rowIndex);
    const kind = rowIndex === 0 ? tableHeader : tableCell;
    let insertAt = (rowStarts[rowIndex] ?? position) + row.nodeSize - 1;
    for (let column = width - 1; column >= 0; column -= 1) {
      const own = kept[rowIndex]?.get(column);
      if (own === undefined) {
        const place: EmptyPlace = spannedOver[rowIndex]?.get(column) ?? { from: null, column: 0 };
        const empty = kind.createAndFill(
          place.from === null ? null : onePlace(place.from.attrs, place.column),
        );
        if (empty !== null) {
          tr.insert(insertAt, empty);
        }
      } else {
        if (!fitsItsPlace(own.cell, kind)) {
          tr.setNodeMarkup(own.position, kind, onePlace(own.cell.attrs, 0));
        }
        insertAt = own.position;
      }
    }
  }
}

/** The spaces Markdown counts as characters (a no-break space), which GFM trims off no cell. */
const CHARACTER_SPACES = /[^\S\n\r \t]/g;

/**
 * Spaces with those Markdown counts as characters as references (`&#xa0;`).
 *
 * @param spaces - The spaces.
 * @returns The same, those as references.
 */
const asReferences = (spaces: string) =>
  spaces.replace(CHARACTER_SPACES, (space) => `&#x${space.charCodeAt(0).toString(16)};`);

/**
 * How the spaces a cell ends with are written after its words.
 *
 * @param spaces - The spaces.
 * @param words - The cell's words before them.
 * @returns The spaces as written.
 */
type CellEnd = (spaces: string, words: string) => string;

/**
 * The spaces a cell ends with as the editor writes them: as references
 * ({@link asReferences}), but as they are after an address written out
 * ({@link endsInAddress}), which a reference would join (the reader keeps
 * them, {@link withCellEdgeSpacesAsReferences}).
 *
 * @param spaces - The spaces.
 * @param words - The cell's words before them.
 * @returns The spaces as written.
 */
const writtenCellEnd: CellEnd = (spaces, words) =>
  endsInAddress(words) ? spaces : asReferences(spaces);

/**
 * A cell as written, with the spaces Markdown counts as characters among
 * those it starts and ends with as references. Found from either end, so a
 * long run of spaces costs its length.
 *
 * @param cell - The cell, between its pipes.
 * @param end - How the spaces it ends with are written.
 * @returns The same, those spaces as references.
 */
function withEdgeSpacesAsReferences(cell: string, end: CellEnd = writtenCellEnd): string {
  let start = 0;
  while (start < cell.length && /\s/.test(cell.charAt(start))) {
    start += 1;
  }
  let wordsEnd = cell.length;
  while (wordsEnd > start && /\s/.test(cell.charAt(wordsEnd - 1))) {
    wordsEnd -= 1;
  }
  const words = cell.slice(start, wordsEnd);
  return asReferences(cell.slice(0, start)) + words + end(cell.slice(wordsEnd), words);
}

/** A cell's alignment, as a table's delimiter row writes it. */
type Alignment = 'left' | 'right' | 'center';

/** A cell as written: its line of Markdown, whether it's a header cell, and its alignment. */
interface WrittenCell {
  /** The cell's words as Markdown, on one line, its `|` escaped. */
  text: string;
  /** Whether it's a header cell. */
  header: boolean;
  /** How it's aligned, if it is. */
  align: Alignment | null;
}

/** The narrowest a column is written: a delimiter row needs three marks. */
const NARROWEST_COLUMN = 3;

/**
 * A cell's alignment.
 *
 * @param attrs - The cell's attributes.
 * @returns Its alignment, or nothing when it has none.
 */
function alignmentOf(attrs: JSONContent['attrs']): Alignment | null {
  const align: unknown = attrs?.align;
  return align === 'left' || align === 'right' || align === 'center' ? align : null;
}

/**
 * A cell's words with each `|` that isn't escaped escaped, or it would end
 * the cell.
 *
 * @param line - The words, as Markdown on one line.
 * @returns The same, its pipes escaped.
 */
export const withPipesEscaped = (line: string) =>
  line.replace(/\\.|\|/g, (found) => (found === '|' ? '\\|' : found));

/**
 * A cell as written: its paragraph as the editor's paragraph writes it
 * (the spaces at its start kept as references, the rest as typed), on one
 * line, with its pipes escaped ({@link withPipesEscaped}), and the spaces
 * Markdown counts as characters at its ends as references
 * ({@link withEdgeSpacesAsReferences}), which marked would trim.
 *
 * @param cell - The cell, its words on one line (`withBlocksOnOneLine`).
 * @param helpers - The Markdown writer's helpers.
 * @returns The cell as written.
 */
function writtenCell(cell: JSONContent, helpers: MarkdownRendererHelpers): WrittenCell {
  const line = withEdgeSpacesAsReferences(
    helpers.renderChildren(cell.content ?? []).replace(/\r?\n/g, ' '),
  );
  return {
    text: withPipesEscaped(line),
    header: cell.type === 'tableHeader',
    align: alignmentOf(cell.attrs),
  };
}

/**
 * A delimiter row's column: its marks, with colons for its alignment.
 *
 * @param width - How wide the column is written.
 * @param align - How it's aligned.
 * @returns The column's marks.
 */
function delimiter(width: number, align: Alignment | null): string {
  const marks = '-'.repeat(width);
  if (align === 'left') {
    return `:${marks}`;
  }
  if (align === 'right') {
    return `${marks}:`;
  }
  return align === 'center' ? `:${marks}:` : marks;
}

/**
 * A table as Markdown, as Tiptap writes one (a blank line above it, columns
 * padded to a width, a header row and the delimiter row under it, alignment
 * from the first cell of each column that has one), except that a cell's
 * spaces are written as the editor shows them: Tiptap made every run of
 * spaces in a cell one space and trimmed its ends, no-break spaces too, with
 * regular expressions that took seconds on a long run. The server keeps a
 * cell's spaces (`kept-spaces.ts`), so readers see them.
 *
 * @param table - The table, its cells on one line and its grid as Markdown writes it.
 * @param helpers - The Markdown writer's helpers.
 * @returns The table as Markdown.
 */
export function writtenTable(table: JSONContent, helpers: MarkdownRendererHelpers): string {
  const rows = (table.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => writtenCell(cell, helpers)),
  );
  const columns = Math.max(0, ...rows.map((row) => row.length));
  if (columns === 0) {
    return '';
  }
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(NARROWEST_COLUMN, ...rows.map((row) => row[column]?.text.length ?? 0)),
  );
  const alignments = Array.from(
    { length: columns },
    (_, column) =>
      rows.map((row) => row[column]?.align ?? null).find((align) => align !== null) ?? null,
  );
  /**
   * A row as written: its cells padded to their columns' widths.
   *
   * @param texts - The row's cells' words.
   * @returns The row's line.
   */
  const line = (texts: readonly string[]) =>
    `| ${widths.map((width, column) => (texts[column] ?? '').padEnd(width)).join(' | ')} |`;
  const [first = []] = rows;
  const hasHeader = first.some((cell) => cell.header);
  const header = hasHeader ? first.map((cell) => cell.text) : [];
  const body = hasHeader ? rows.slice(1) : rows;
  return [
    '',
    line(header),
    `| ${widths.map((width, column) => delimiter(width, alignments[column] ?? null)).join(' | ')} |`,
    ...body.map((row) => line(row.map((cell) => cell.text))),
    '',
  ].join('\n');
}

/**
 * A row's pieces between the pipes that end its cells: those not escaped
 * by a backslash, counted as marked and GFM count them (`\\|` is a
 * backslash and a pipe that ends a cell).
 *
 * @param row - The row, as written.
 * @returns Its pieces, the pipes left out.
 */
function piecesBetweenPipes(row: string): string[] {
  const pieces: string[] = [];
  let start = 0;
  let backslashes = 0;
  for (let at = 0; at < row.length; at += 1) {
    const character = row.charAt(at);
    if (character === '|' && backslashes % 2 === 0) {
      pieces.push(row.slice(start, at));
      start = at + 1;
    }
    backslashes = character === '\\' ? backslashes + 1 : 0;
  }
  pieces.push(row.slice(start));
  return pieces;
}

/**
 * The references the reader writes for the spaces a cell ends with: a
 * capital X and capital digits (`&#XA0;`), which tell them from any written
 * in the table ({@link withCellEdgeSpacesAsReferences}).
 *
 * @param spaces - The spaces.
 * @returns The same, those Markdown counts as characters as such references.
 */
const asReaderReferences = (spaces: string) =>
  spaces.replace(
    CHARACTER_SPACES,
    (space) => `&#X${space.charCodeAt(0).toString(16).toUpperCase()};`,
  );

/** The reader's references a cell's words end with ({@link asReaderReferences}), spaces between them. */
const READER_REFERENCES_END = /(?:&#X[\dA-F]+;[ \t]*)*&#X[\dA-F]+;$/;

/** A table as the editor's reader hands it to marked ({@link withCellEdgeSpacesAsReferences}). */
export interface TableAsRead {
  /** The table's lines, the spaces at its cells' edges as references. */
  table: string;
  /**
   * Where a cell's words end, before the references the reader wrote for
   * the spaces after them, which are read apart from them.
   *
   * @param cell - The cell's text, as marked read it.
   * @returns Where its words end.
   */
  wordsEnd: (cell: string) => number;
}

/**
 * A table as written, with the spaces Markdown counts as characters (a
 * no-break space) at the start and end of each cell as references, for
 * marked's reader: it trims a cell as JavaScript trims, those spaces too,
 * and reads a row of only them as none, where GFM, and the server, trim
 * only spaces and tabs, so the editor dropped what readers see. A pipe that
 * isn't escaped ends a cell, as GFM splits a row
 * ({@link piecesBetweenPipes}). Those at a cell's end are to be read apart
 * from its words: read with them, a backslash before them would escape the
 * first `&`, and an address written out would run on into them, where the
 * server reads the space after the backslash or the address. They're told
 * apart by their form ({@link asReaderReferences}), when the table holds no
 * reference of that form already; else every one is read with the words.
 *
 * @param table - The table's lines, as written.
 * @returns The table as read, and where a cell's words end.
 */
export function withCellEdgeSpacesAsReferences(table: string): TableAsRead {
  const apart = !table.includes('&#X');
  /**
   * The spaces a cell ends with as references, of the form that tells them apart.
   *
   * @param spaces - The spaces.
   * @returns The references.
   */
  const end: CellEnd = (spaces) => (apart ? asReaderReferences(spaces) : asReferences(spaces));
  return {
    table: table
      .split('\n')
      .map((row) =>
        piecesBetweenPipes(row)
          .map((cell) => withEdgeSpacesAsReferences(cell, end))
          .join('|'),
      )
      .join('\n'),
    /**
     * Where a cell's words end, before the references added after them.
     *
     * @param cell - The cell as read.
     * @returns The place.
     */
    wordsEnd: (cell) =>
      apart ? (READER_REFERENCES_END.exec(cell)?.index ?? cell.length) : cell.length,
  };
}

/**
 * A row's cells as GFM splits them: at each pipe that isn't escaped
 * ({@link piecesBetweenPipes}: `\\|` is a backslash and a cell's end),
 * without the pipes at the row's ends (a pipe in code splits it too).
 *
 * @param row - The row, as written.
 * @returns Its cells.
 */
function cellsOf(row: string): string[] {
  const pieces = piecesBetweenPipes(row);
  /**
   * Whether a piece is only what's outside the row's first or last pipe.
   *
   * @param piece - The piece.
   * @returns Whether it's blank.
   */
  const isEdge = (piece: string | undefined) => piece !== undefined && /^[ \t]*$/.test(piece);
  const from = pieces.length > 1 && isEdge(pieces[0]) ? 1 : 0;
  const to = pieces.length - from > 1 && isEdge(pieces.at(-1)) ? pieces.length - 1 : pieces.length;
  return pieces.slice(from, to);
}

/** A line shaped like a table's delimiter row: cells of dashes, a colon at either end of one for its alignment. */
export const DELIMITER_ROW =
  /^ {0,3}(?:\|[ \t]*)?:?-+:?(?:[ \t]*\|[ \t]*:?-+:?)*(?:[ \t]*\|)?[ \t]*$/;

/** What tells a delimiter row from a heading's underline or a rule: a pipe or a colon. */
const DELIMITER_MARK = /[|:]/;

/** Indentation that makes a line code where no words go on: four columns. */
const CODE_INDENT = /^(?: {4}| {0,3}\t)/;

/**
 * Whether two lines of words start a table, as GFM reads them, also in the
 * middle of a paragraph: a delimiter row ({@link DELIMITER_ROW}) with a pipe
 * or a colon in it, under a line with as many cells, the table's header. A
 * header indented as code isn't one: under words it's more of them. A line
 * shaped like a delimiter row under a line with other cells is words
 * (`a | b⏎| - |`).
 *
 * @param header - The line above.
 * @param row - The line under it.
 * @returns Whether they do.
 */
export function startsTableWith(header: string, row: string): boolean {
  return (
    DELIMITER_ROW.test(row) &&
    DELIMITER_MARK.test(row) &&
    !CODE_INDENT.test(header) &&
    cellsOf(header).length === row.match(/-+/g)?.length
  );
}

/**
 * Where a table starts among a paragraph's lines, as the server reads it
 * ({@link startsTableWith}).
 *
 * @param lines - The paragraph's lines.
 * @returns Where the line that's the table's header starts, or -1.
 */
export function tableStartIn(lines: string): number {
  let at = 0;
  for (let end = lines.indexOf('\n'); end !== -1;) {
    const next = lines.indexOf('\n', end + 1);
    if (
      startsTableWith(lines.slice(at, end), lines.slice(end + 1, next === -1 ? undefined : next))
    ) {
      return at;
    }
    at = end + 1;
    end = next;
  }
  return -1;
}
