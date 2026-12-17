/**
 * @file Where a search found a task outside its number and title, under its
 * title in the Tasks table: "In a comment by Ann Smith:" and a short
 * excerpt with the words found marked. The service builds the excerpt as
 * text (`TaskSearchFound`), so nothing here is HTML from the database. The
 * request list's line (`_requests/search-found.tsx`) speaks of replies and
 * notes and of a request's two sides, so tasks have their own. Its text
 * comes from `tasks.found`.
 */
import { useTranslations } from 'next-intl';

import type { TaskSearchFound as Found } from '@/server/tasks';

/**
 * The line that says where a search found a task, with its excerpt: in its
 * description, in the reader's own comment, or in someone else's, by name
 * (or without one, when the author has none or their account is gone).
 *
 * @param props - Component props.
 * @param props.found - Where it was found (`TaskListItem.found`).
 */
export default function TaskSearchFound({ found }: { found: Found }) {
  const t = useTranslations('tasks.found');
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
    line = t.rich('own', { excerpt });
  } else if (author.name) {
    line = t.rich('by', { name: author.name, excerpt });
  } else {
    line = t.rich('unnamed', { excerpt });
  }
  return <span className="text-xs wrap-anywhere text-muted-foreground">{line}</span>;
}
