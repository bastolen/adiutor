/**
 * @file The link in a history that shows its earlier entries: a request's
 * conversation, a task's activity. A client component for one reason: once
 * every entry is shown the link is gone, and focus then moves to the
 * heading of the card it was in instead of falling to the page.
 */
'use client';

import Link from 'next/link';
import { type ReactNode, useLayoutEffect, useRef } from 'react';

import cn from '@/lib/cn';

import restoreFocusIfLost from './focus-fallback';
import LinkPendingIndicator from './link-pending';
import { focusRing } from './styles';

/**
 * A link that loads earlier entries of the history it's in, without
 * scrolling the page. It shows a spinner while they load.
 *
 * @param props - Component props.
 * @param props.href - The page with more of the history.
 * @param props.children - The link's text.
 */
export default function ShowEarlierLink({ href, children }: { href: string; children: ReactNode }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const followed = useRef(false);

  useLayoutEffect(() => {
    const link = linkRef.current;
    return () => {
      // The last earlier entries arrived and took this link away: don't leave focus on <body>.
      if (followed.current) {
        restoreFocusIfLost(link);
      }
    };
  }, []);

  return (
    <Link
      ref={linkRef}
      href={href}
      scroll={false}
      onClick={() => {
        followed.current = true;
      }}
      className={cn(
        '-my-0.5 inline-flex w-fit items-center gap-2 rounded-sm py-0.5 text-sm font-medium text-highlight underline-offset-4 hover:underline',
        focusRing,
      )}
    >
      <LinkPendingIndicator>{children}</LinkPendingIndicator>
    </Link>
  );
}
