/**
 * @file Building a graph's points from a report on the server, in the
 * reader's language: along the months, oldest first, and along names, cut
 * short for the axis. Free of Recharts, so a server component can call it.
 */
import { formatMonth, formatShortMonth } from '@/lib/format';
import type { Locale } from '@/lib/i18n/locales';

import type { ChartPoint } from './series';

/** The longest name an axis shows whole, in characters; a longer one is cut short. */
const NAME_LENGTH = 22;

/** A point's values and how the tooltip shows them, by series key. */
type PointValues = Pick<ChartPoint, 'values' | 'shown'>;

/**
 * A graph's points along a report's months, the oldest first, as a graph
 * reads from left to right; a report lists them this month first.
 *
 * @param rows - The report's rows, each with its month (`YYYY-MM`).
 * @param locale - The reader's language.
 * @param read - A row's values and how they're shown.
 * @returns The points, each labelled with its month in short, and named in full.
 */
export function monthPoints<Row extends { month: string }>(
  rows: readonly Row[],
  locale: Locale,
  read: (row: Row) => PointValues,
): ChartPoint[] {
  return [...rows]
    .sort((a, b) => a.month.localeCompare(b.month))
    .map((row) => ({
      key: row.month,
      label: formatShortMonth(row.month, locale),
      title: formatMonth(row.month, locale),
      ...read(row),
    }));
}

/**
 * A name as an axis shows it: whole when it's short, or cut short with an
 * ellipsis; the tooltip names it in full.
 *
 * @param name - The name.
 * @returns The name for the axis.
 */
export function axisName(name: string): string {
  const characters = Array.from(name);
  if (characters.length <= NAME_LENGTH) {
    return name;
  }
  return `${characters
    .slice(0, NAME_LENGTH - 1)
    .join('')
    .trimEnd()}…`;
}
