/**
 * @file A time in a table cell of hours, which the hours report on Reports
 * and a company's Hours tab share: in hours and minutes, or a dash for none.
 */
import type { ReactNode } from 'react';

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
export default function timeOrNone(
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
