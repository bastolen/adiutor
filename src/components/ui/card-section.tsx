/**
 * @file The parts of a card that holds several settings, like Settings'
 * Attachments card: each part has a heading of its own (an `h3` under the
 * card's `h2`, or an `h2` in a card without a title), an optional description and its controls, and the parts are
 * divided by lines. Each part is a group named by its heading, so a screen
 * reader says which part a "Save" belongs to.
 *
 * A client component because its ids come from `useId` (why: "Ids stay unique
 * across pages kept alive" in docs/design.md).
 */
'use client';

import { type ReactNode, useId } from 'react';

import cn from '@/lib/cn';

import { readableWidth } from './styles';

/**
 * The divided list of a card's parts, edge to edge: give the `Card` `flush`,
 * so each part brings the card's 24px padding itself.
 *
 * @param props - Component props.
 * @param props.children - The parts, each a {@link CardSection}.
 */
export function CardSections({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-border border-t border-border">{children}</div>;
}

/**
 * Props for {@link CardSection}.
 */
interface CardSectionProps {
  /** The part's heading, which also names its group. */
  title: string;
  /** The heading's level: `h2` in a card without a title of its own. */
  headingLevel?: 'h2' | 'h3';
  /** Short explanation below the heading. */
  description?: string;
  /** Controls shown next to the heading, e.g. a button; vertically centred against it. */
  actions?: ReactNode;
  /** Content shown in a separated area at the part's bottom, e.g. a table's pagination. */
  footer?: ReactNode;
  /** Leaves out the padding around the content, e.g. for an edge-to-edge table. */
  flush?: boolean;
  /** The part's controls. */
  children: ReactNode;
}

/**
 * One part of a card: its heading and description, with any actions beside
 * them, then its content, with the card's 24px padding on every side, and
 * any footer. The actions, the footer and `flush` work as `Card`'s own.
 */
export default function CardSection({
  title,
  headingLevel: Heading = 'h3',
  description = '',
  actions = null,
  footer = null,
  flush = false,
  children,
}: CardSectionProps) {
  const headingId = useId();
  return (
    <div role="group" aria-labelledby={headingId}>
      <div className={cn('flex flex-col gap-4 pt-6', !flush && 'pb-6')}>
        <div className="flex flex-wrap items-center justify-between gap-4 px-6">
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-1">
            <Heading id={headingId} className="text-sm font-semibold text-foreground">
              {title}
            </Heading>
            {description && (
              <p className={cn('text-sm text-muted-foreground', readableWidth)}>{description}</p>
            )}
          </div>
          {/* Wraps onto more lines rather than running past the card's edge on a narrow screen. */}
          {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </div>
        <div className={cn(!flush && 'px-6')}>{children}</div>
      </div>
      {footer && (
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border bg-muted/60 px-6 py-3">
          {footer}
        </div>
      )}
    </div>
  );
}
