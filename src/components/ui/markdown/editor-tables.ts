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
 * Loaded only with the editor (`MarkdownField`'s `import()`).
 */
import type { Attrs, Node as ProseMirrorNode, NodeType } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';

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
