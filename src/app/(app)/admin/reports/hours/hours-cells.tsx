/**
 * @file The four columns of hours that the hours report's tables share:
 * reserved, logged, counted and not counted, each a time in hours and minutes
 * (a dash for none), right-aligned.
 */
import type { ReactNode } from 'react';

import { Td, Th } from '@/components/ui/table';
import type { HoursRow } from '@/server/hours';

/** The columns, in their order. */
const COLUMNS = ['reserved', 'logged', 'counted', 'notCounted'] as const;

/** The columns' headings. */
export type HoursHeadings = Record<(typeof COLUMNS)[number], string>;

/**
 * The columns' header cells.
 *
 * @param headings - Each column's heading.
 * @returns The cells.
 */
export function hoursHeadCells(headings: HoursHeadings) {
  return COLUMNS.map((column) => (
    <Th key={column} className="text-right">
      {headings[column]}
    </Th>
  ));
}

/**
 * A time in a cell: in hours and minutes, or a dash for none, which screen
 * readers read as the word, so a table of mostly empty months stays easy to
 * scan.
 *
 * @param minutes - The time, in minutes.
 * @param words - How it's said.
 * @param words.duration - Says a time in hours and minutes.
 * @param words.none - The word for no time.
 * @returns The cell's content.
 */
export function timeOrNone(
  minutes: number,
  { duration, none }: { duration: (minutes: number) => string; none: string },
): ReactNode {
  return minutes === 0 ? (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        —
      </span>
      <span className="sr-only">{none}</span>
    </>
  ) : (
    duration(minutes)
  );
}

/**
 * A row's cells.
 *
 * @param row - The row's hours, in minutes.
 * @param words - How a time is said.
 * @param words.duration - Says a time in hours and minutes.
 * @param words.none - The word for no time.
 * @returns The cells.
 */
export function hoursCells(
  row: HoursRow,
  words: { duration: (minutes: number) => string; none: string },
) {
  return COLUMNS.map((column) => (
    <Td key={column} className="text-right whitespace-nowrap tabular-nums">
      {timeOrNone(row[column], words)}
    </Td>
  ));
}
