/**
 * @file A row of the cards next to a page's main column: a request's
 * (Details, Fields, Dates and deadlines) and a task's (Details). A name with
 * its value beside it, or below it when the value needs the card's whole
 * width. The kind of value decides which, never the language, so a card
 * looks the same in every one.
 */
import type { ReactNode } from 'react';

import cn from '@/lib/cn';

/**
 * The list the rows stand in: one column next to the main column on a wide
 * screen and on a phone, two in between. There the rows run down the first
 * column and on in the second, so rows of different heights leave no holes.
 */
export const detailList =
  'grid grid-cols-1 gap-y-3 sm:max-xl:block sm:max-xl:columns-2 sm:max-xl:gap-x-6 sm:max-xl:*:mb-3 sm:max-xl:*:break-inside-avoid';

/** Where a row's value stands: next to its name, or under it with the card's whole width. */
export type DetailLayout = 'beside' | 'below';

/**
 * One row: a name and its value.
 *
 * @param props - Component props.
 * @param props.term - What it is, e.g. "Status".
 * @param props.layout - Where the value stands. `beside` is for one short value: a badge, a name,
 *   a date. `below` is for a control, a list or a longer text.
 * @param props.id - Its anchor, for a detail a link points at (the rating).
 * @param props.change - The button that changes the value, at the end of its first line. Only
 *   with `below`: next to a value beside its name there's no room for one.
 * @param props.menu - The row's "⋯" menu (`RowMenu`), at the end of its first line, for a row
 *   whose actions are several (a milestone: change or remove). Only with `below`, like `change`.
 * @param props.more - What belongs under the value, with the row's whole width, e.g. "Subscribe".
 * @param props.children - The value.
 */
export default function DetailRow({
  term,
  layout = 'beside',
  id = undefined,
  change = null,
  menu = null,
  more = null,
  children,
}: {
  term: string;
  layout?: DetailLayout;
  id?: string;
  change?: ReactNode;
  menu?: ReactNode;
  more?: ReactNode;
  children: ReactNode;
}) {
  const beside = layout === 'beside';
  return (
    <div
      id={id}
      className={cn(
        'min-w-0 scroll-mt-24',
        beside
          ? 'grid grid-cols-[6.5rem_minmax(0,1fr)] items-baseline gap-x-2'
          : 'flex flex-col gap-1.5',
      )}
    >
      <dt className="text-xs font-medium wrap-anywhere hyphens-auto text-muted-foreground">
        {term}
      </dt>
      <dd
        className={cn(
          'min-w-0 text-sm text-pretty wrap-anywhere text-foreground',
          beside
            ? 'flex flex-wrap items-center gap-x-2 gap-y-1'
            : 'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2',
        )}
      >
        {beside ? (
          children
        ) : (
          <>
            <div className={cn('min-w-0', !change && !menu && 'col-span-2')}>{children}</div>
            {/* A quiet button: its text ends at the card's edge, on the value's first line. */}
            {change && <div className="-my-1 -mr-3">{change}</div>}
            {/* An icon button: its icon, not its edge, ends at the card's edge. */}
            {menu && <div className="-my-1 -mr-2">{menu}</div>}
            {more && <div className="col-span-2 flex flex-wrap gap-2">{more}</div>}
          </>
        )}
      </dd>
    </div>
  );
}
