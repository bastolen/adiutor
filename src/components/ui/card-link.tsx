/**
 * @file A link to a card on the same page: it brings the card into view and
 * moves focus to its heading, which Next.js doesn't do for an anchor.
 */
'use client';

import type { ReactNode } from 'react';

import { showAndFocus, shownElementById } from './focus-fallback';
import TextLink from './text-link';

/**
 * A link to a card on this page, underlined so a list of them reads as links.
 * A click with a modifier key (a new tab) is
 * left to the browser.
 *
 * @param props - Link props.
 * @param props.card - The card's anchor (its `id`).
 * @param props.children - The link's text.
 */
export default function CardLink({ card, children }: { card: string; children: ReactNode }) {
  return (
    <TextLink
      href={`#${card}`}
      onClick={(event) => {
        const target = shownElementById(card);
        if (
          !target ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        showAndFocus(target);
      }}
    >
      {children}
    </TextLink>
  );
}
