/**
 * @file A list that shows its first few items, or the ones that matter now,
 * and the rest when asked: a "Show all" button under it that expands it in
 * place and goes away, with focus moving to the first item it adds. Expanded,
 * every item is in its own place in the order, so one that starts or stops
 * mattering doesn't move under the reader's hands. Whether it's expanded is kept
 * while the page is (a view the reader chose, like a scroll position, not a
 * message or an open dialog, so not transient state). Presentational: its
 * text comes from its caller.
 */
'use client';

import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

import cn from '@/lib/cn';

import Button from './button';
import { focusRing } from './styles';

/** What can take focus in an item, for the first item added. */
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Props for {@link ShowMoreList}. */
interface ShowMoreListProps {
  /** The list's name for screen readers. */
  label: string;
  /** How many of the first items it shows until it's expanded. Defaults to none but the `always` ones. */
  shown?: number;
  /** The button's text, e.g. "Show all 7 files". */
  moreLabel: string;
  /** The items, each with a key of its own; an `always` one shows wherever it is in the order. */
  items: readonly { key: string; content: ReactNode; always?: boolean }[];
  /** Rows with a line between them, edge to edge: for a `flush` card, whose rows bring its padding. */
  divided?: boolean;
}

/**
 * A list that shows more when asked.
 *
 * @param props - List props.
 * @param props.label - The list's name for screen readers.
 * @param props.shown - How many of the first items it shows until it's expanded.
 * @param props.moreLabel - The button's text.
 * @param props.items - The items.
 * @param props.divided - Whether its items are edge-to-edge rows with lines between them.
 */
export default function ShowMoreList({
  label,
  shown = 0,
  moreLabel,
  items,
  divided = false,
}: ShowMoreListProps) {
  const [expanded, setExpanded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // Set when the button is pressed, so focus moves once the added items are there.
  const justExpanded = useRef(false);
  const visible = items.filter((item, index) => index < shown || item.always);
  // Where the first item the button adds ends up once they're all there.
  const firstHidden = items.findIndex((item, index) => index >= shown && !item.always);

  useLayoutEffect(() => {
    if (!justExpanded.current) {
      return;
    }
    justExpanded.current = false;
    // The button that had focus is gone: the first item it added takes it, or what can in that item.
    const added = list.current?.children[firstHidden];
    if (added instanceof HTMLElement) {
      const control = added.querySelector<HTMLElement>(FOCUSABLE);
      if (!control) {
        added.tabIndex = -1;
      }
      (control ?? added).focus();
    }
  }, [expanded, firstHidden]);

  return (
    <div className={cn('flex flex-col', !divided && 'gap-2')}>
      <ul
        ref={list}
        aria-label={label}
        className={cn(
          'flex flex-col',
          // No line of its own while it has nothing to show.
          divided && 'divide-y divide-border border-t border-border empty:hidden',
        )}
      >
        {(expanded ? items : visible).map(({ key, content }) => (
          <li key={key} className={focusRing}>
            {content}
          </li>
        ))}
      </ul>
      {!expanded && firstHidden !== -1 && (
        <div className={cn(divided && 'border-t border-border px-6 py-4')}>
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            onClick={() => {
              justExpanded.current = true;
              setExpanded(true);
            }}
          >
            {moreLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
