/**
 * @file The five columns of counts that the Requests report's tables share:
 * the requests raised, solved, cancelled and reopened, and how many were
 * open at the end, each a number (a dash for none), right-aligned.
 */
import type { ReactNode } from 'react';

import { Td, Th } from '@/components/ui/table';
import type { RequestTotals } from '@/lib/reports';

/** The columns, in their order. */
const COLUMNS = ['raised', 'solved', 'cancelled', 'reopened', 'openAtEnd'] as const;

/** The columns' headings. */
export type RequestHeadings = Record<(typeof COLUMNS)[number], string>;

/** How a count is said. */
export interface CountWords {
  /** Says a number as the reader reads it. */
  count: (count: number) => string;
  /** The word for none. */
  none: string;
}

/**
 * The columns' header cells.
 *
 * @param headings - Each column's heading.
 * @returns The cells.
 */
export function requestHeadCells(headings: RequestHeadings) {
  return COLUMNS.map((column) => (
    <Th key={column} className="text-right">
      {headings[column]}
    </Th>
  ));
}

/**
 * A count in a cell: the number, or a dash for none, which screen readers
 * read as the word, so a table of mostly empty months stays easy to scan.
 *
 * @param count - The count.
 * @param words - How it's said.
 * @returns The cell's content.
 */
export function countOrNone(count: number, words: CountWords): ReactNode {
  return count === 0 ? (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        —
      </span>
      <span className="sr-only">{words.none}</span>
    </>
  ) : (
    words.count(count)
  );
}

/**
 * A row's cells.
 *
 * @param row - The row's counts.
 * @param words - How a count is said.
 * @returns The cells.
 */
export function requestCells(row: RequestTotals, words: CountWords) {
  return COLUMNS.map((column) => (
    <Td key={column} className="text-right whitespace-nowrap tabular-nums">
      {countOrNone(row[column], words)}
    </Td>
  ));
}
