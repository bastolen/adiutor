/**
 * @file Where a search found a request outside its title and number, under
 * its title on the list and on a board card: "In a reply by Ann Smith:" and
 * a short excerpt with the words found marked. The service builds the
 * excerpt as text (`SearchFound`), so nothing here is HTML from the
 * database. Its text comes from `requests.found`.
 */
import { useTranslations } from 'next-intl';

import type { SearchFound as Found } from '@/server/requests';

import { personName, type SideNames } from './request-person';

/**
 * The line that says where a search found a request, with its excerpt.
 *
 * @param props - Component props.
 * @param props.found - Where it was found (`RequestListItem.found`).
 * @param props.names - The names that stand in for someone without one.
 */
export default function SearchFound({ found, names }: { found: Found; names: SideNames }) {
  const t = useTranslations('requests.found');
  /**
   * The excerpt's parts, the words found marked, for the message's `<excerpt>` tag.
   *
   * @returns The parts.
   */
  const excerpt = () =>
    found.excerpt.map((part, index) =>
      part.match ? (
        // The parts are in a fixed order and never move, so their place is their key.
        // eslint-disable-next-line react/no-array-index-key -- a fixed list of text parts
        <mark key={index} className="rounded-sm bg-warning-soft px-0.5 text-foreground">
          {part.text}
        </mark>
      ) : (
        part.text
      ),
    );
  const { author, place } = found;
  let line;
  if (place === 'description' || author === null) {
    line = t.rich('description', { excerpt });
  } else if (author.isViewer) {
    line = t.rich('own', { place, excerpt });
  } else {
    const name = personName(author, names);
    line = name ? t.rich('by', { place, name, excerpt }) : t.rich('unnamed', { place, excerpt });
  }
  return <span className="text-xs wrap-anywhere text-muted-foreground">{line}</span>;
}
