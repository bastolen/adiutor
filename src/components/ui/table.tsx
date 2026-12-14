/**
 * @file Semantic table for lists of records (members, invitations, ...).
 */
import type { ComponentProps, ReactNode } from 'react';

import cn from '@/lib/cn';

import { focusRing } from './styles';

/**
 * Props for {@link Table}.
 */
interface TableProps {
  /** Describes the table for screen readers. */
  caption: string;
  /**
   * Whether it's wide enough to scroll sideways on a phone with nothing in it
   * to focus (a report's table of numbers): its scroll area then takes focus
   * itself, so the keyboard can scroll it, named by the caption.
   */
  wide?: boolean;
  /** `<thead>` and `<tbody>` content. */
  children: ReactNode;
}

/**
 * A full-width table that scrolls sideways on narrow screens instead of
 * breaking the layout. The caption names it for screen readers. A `wide`
 * table's scroll area is a focusable region, so it can be scrolled with the
 * keyboard alone.
 */
export function Table({ caption, wide = false, children }: TableProps) {
  return (
    // `relative` keeps visually hidden text (absolutely positioned) inside the scroll area;
    // otherwise it escapes and makes the whole page scroll sideways on small screens.
    <div
      className={cn('relative overflow-x-auto', wide && cn('rounded-md', focusRing))}
      {...(wide && {
        role: 'region',
        'aria-label': caption,
        // Focusable, so the keyboard reaches a scroll area that may hold no link.
        tabIndex: 0,
      })}
    >
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

/**
 * A column header cell.
 */
export function Th({ className = '', ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope="col"
      className={cn(
        'border-y border-border bg-muted/60 px-4 py-2.5 text-xs font-medium tracking-wide text-muted-foreground uppercase sm:px-6',
        className,
      )}
      {...props}
    />
  );
}

/** Whether a row, and each of its cells, stacks on a phone. */
interface StackedProps {
  /**
   * Below `sm`, the row's cells go below each other, e.g. a row's buttons
   * below its text, where beside it neither would fit. Set it on the row and
   * on every cell that shows there; the heading of a cell that goes below is
   * hidden there. Their roles are set then, since a browser can drop a
   * table's own roles with its layout.
   */
  stacked?: boolean;
}

/**
 * A data cell. Buttons in it keep their label on one line: a table gives a
 * column only the width its content needs at least, so a button that may
 * wrap (as buttons do elsewhere when they run out of room) would be squeezed
 * onto two lines in a row that has room for one.
 */
export function Td({
  className = '',
  stacked = false,
  ...props
}: ComponentProps<'td'> & StackedProps) {
  return (
    <td
      {...(stacked && { role: 'cell' })}
      className={cn(
        stacked && 'max-sm:block',
        'px-4 py-3 align-middle text-foreground sm:px-6 [&_[data-button]]:whitespace-nowrap',
        className,
      )}
      {...props}
    />
  );
}

/**
 * Classes for the first cell of the viewer's own row in a table of people: a
 * 3px bar in the accent colour on its left edge, so they can spot themselves
 * while scrolling. Decorative: the row also says it in words (`YouBadge`).
 */
export const ownRowCell = 'shadow-[inset_3px_0_0_0_var(--color-highlight)]';

/**
 * A body row with a divider below it and a subtle hover.
 */
export function Tr({
  className = '',
  stacked = false,
  ...props
}: ComponentProps<'tr'> & StackedProps) {
  return (
    <tr
      {...(stacked && { role: 'row' })}
      className={cn(
        'border-b border-border last:border-b-0 hover:bg-muted/40',
        stacked && 'max-sm:block',
        className,
      )}
      {...props}
    />
  );
}
