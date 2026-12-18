/**
 * @file A row of counts (for instance a project's tasks per status), each a
 * link to what it counts when there is something to show.
 */
import Link from 'next/link';

import cn from '@/lib/cn';

import { focusRing } from './styles';

/** One count in a {@link StatLinks} row. */
export interface StatLinkItem {
  /** Identifies the item among the others. */
  key: string;
  /** The number, already formatted by the caller. */
  value: string;
  /** What the number counts. */
  label: string;
  /** Where the count leads; none (or null) shows plain text, e.g. for a 0. */
  href?: string | null;
}

/** What every cell shares: its room and the stacked value and label. */
const CELL = 'flex h-full flex-col gap-0.5 rounded-lg px-3 py-2';

/**
 * A responsive grid of counts, five to a row in a wide card, wrapping on a
 * phone.
 *
 * @param props - Component props.
 * @param props.label - Names the list for screen readers.
 * @param props.items - The counts, in order.
 */
export default function StatLinks({ label, items }: { label: string; items: StatLinkItem[] }) {
  return (
    <ul aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-1">
      {items.map(({ key, value, label: text, href }) => {
        const content = (
          <>
            <span className="text-2xl font-semibold text-foreground tabular-nums">{value}</span>
            <span className="text-sm text-muted-foreground">{text}</span>
          </>
        );
        return (
          <li key={key}>
            {href ? (
              <Link
                href={href}
                className={cn(CELL, 'cursor-pointer transition-colors hover:bg-muted', focusRing)}
              >
                {content}
              </Link>
            ) : (
              <div className={CELL}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
