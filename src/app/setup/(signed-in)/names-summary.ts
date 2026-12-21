/**
 * @file The names in a list, as short as a row of the guided setup has room
 * for.
 */
import { formatList } from '@/lib/format';
import type { Locale } from '@/lib/i18n/locales';

/** How many names are written out at most; of a longer list, the first three and how many more. */
const MAX_NAMES = 4;

/** What the message for a longer list needs. */
interface LongList extends Record<string, string | number> {
  /** The first name. */
  first: string;
  /** The second name. */
  second: string;
  /** The third name. */
  third: string;
  /** How many more there are. */
  count: number;
}

/**
 * Writes a list's names in a line: "Hotfix, Bug and Support", or "Hotfix,
 * Bug, Support and 3 more".
 *
 * @param names - The names, in order; the first few are enough of a long list.
 * @param locale - The reader's language.
 * @param more - Translates the line for a longer list (`setup.extras.more`).
 * @param total - How many there are, when `names` is only the first of them.
 * @returns The line, or `null` for an empty list.
 */
export default function namesSummary(
  names: readonly string[],
  locale: Locale,
  more: (list: LongList) => string,
  total = names.length,
): string | null {
  const [first, second, third] = names;
  if (total > MAX_NAMES && first !== undefined && second !== undefined && third !== undefined) {
    return more({ first, second, third, count: total - 3 });
  }
  return names.length > 0 ? formatList(names, locale) : null;
}
