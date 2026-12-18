/**
 * @file A line that opens to show more, for what explains a page but isn't
 * needed every time, such as how a report counts, or a long record few
 * readers need, such as an error's stack trace on Logs › Errors. It's a native `<details>`,
 * so it works with the keyboard and before JavaScript loads, find in page can
 * open it, and the browser keeps it as the reader left it while the page is
 * there. Never put anything in it that the reader needs to understand what
 * already shows. Presentational: its text comes from its caller.
 */
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

import cn from '@/lib/cn';

import { focusRing, readableWidth } from './styles';

/**
 * Props for {@link Disclosure}.
 */
interface DisclosureProps {
  /** The line that opens it, e.g. "How this is counted". */
  summary: string;
  /** What it shows once open. */
  children: ReactNode;
}

/**
 * The line, closed at first, with a chevron that turns when it's open.
 *
 * @param props - Disclosure props.
 * @param props.summary - The line that opens it.
 * @param props.children - What it shows once open.
 */
export default function Disclosure({ summary, children }: DisclosureProps) {
  return (
    <details className={cn('group text-sm text-muted-foreground', readableWidth)}>
      {/* As a flex container it has no marker of its own; Safari's needs hiding by name. The
          chevron's margin puts its stroke, not its box, on the edge of the text above. */}
      <summary
        className={cn(
          'flex w-fit cursor-pointer items-center gap-1.5 rounded-sm py-1 font-medium transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden',
          focusRing,
        )}
      >
        <ChevronRight
          aria-hidden="true"
          className="-ml-1 size-4 shrink-0 transition-transform group-open:rotate-90"
        />
        {summary}
      </summary>
      <div className="pt-2 pl-4.5">{children}</div>
    </details>
  );
}
