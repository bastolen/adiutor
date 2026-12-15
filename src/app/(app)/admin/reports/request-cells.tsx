/**
 * @file The columns that the Requests report's tables share: five of counts
 * (the requests raised, solved, cancelled and reopened, and how many were
 * open at the end), each a number, and two of times (the median first
 * response and solution), each in hours and minutes; a dash for none,
 * right-aligned.
 */
import type { ReactNode } from 'react';

import { Td, Th } from '@/components/ui/table';
import type { RequestTimes, RequestTotals } from '@/lib/reports';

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
 * None in a cell: a dash, which screen readers read as the word, so a table
 * of mostly empty months stays easy to scan.
 *
 * @param word - The word for none.
 * @returns The cell's content.
 */
function noneShown(word: string): ReactNode {
  return (
    <>
      <span aria-hidden="true" className="text-muted-foreground">
        —
      </span>
      <span className="sr-only">{word}</span>
    </>
  );
}

/**
 * A count in a cell: the number, or a dash for none.
 *
 * @param count - The count.
 * @param words - How it's said.
 * @returns The cell's content.
 */
export function countOrNone(count: number, words: CountWords): ReactNode {
  return count === 0 ? noneShown(words.none) : words.count(count);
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

/** The columns of times, in their order. */
const TIME_COLUMNS = ['firstResponse', 'solution'] as const;

/** The time columns' headings. */
export type TimeHeadings = Record<(typeof TIME_COLUMNS)[number], string>;

/** How a time is said. */
export interface TimeWords {
  /** Says a time, in minutes, in hours and minutes (e.g. "2 h 30 min"). */
  duration: (minutes: number) => string;
  /** The word for none. */
  none: string;
}

/**
 * The time columns' header cells.
 *
 * @param headings - Each column's heading.
 * @returns The cells.
 */
export function timeHeadCells(headings: TimeHeadings) {
  return TIME_COLUMNS.map((column) => (
    <Th key={column} className="text-right">
      {headings[column]}
    </Th>
  ));
}

/**
 * A row's time cells: each median in hours and minutes, or a dash where
 * there's none (no reply, or no request done).
 *
 * @param row - The row's times.
 * @param words - How a time is said.
 * @returns The cells.
 */
export function timeCells(row: RequestTimes, words: TimeWords) {
  return TIME_COLUMNS.map((column) => {
    const minutes = row[column];
    return (
      <Td key={column} className="text-right whitespace-nowrap tabular-nums">
        {minutes === null ? noneShown(words.none) : words.duration(minutes)}
      </Td>
    );
  });
}
