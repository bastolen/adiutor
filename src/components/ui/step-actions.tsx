/**
 * @file The buttons under one step of something done in several pages, like
 * the guided setup (decision 0097): back, and the one button that goes on.
 *
 * A client component because its ids come from `useId` (why: "Ids stay unique
 * across pages kept alive" in docs/design.md).
 */
'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';

import Button from './button';

/** Props for {@link StepActions}. */
interface StepActionsProps {
  /** The step before, or `null` when there's none to go back to. */
  back?: { href: string; label: string } | null;
  /** The text of the button that goes on. */
  forwardLabel: string;
  /** `secondary` when going on leaves the step as it was, e.g. skipping it. */
  forwardVariant?: 'primary' | 'secondary';
  /**
   * The next step's page, when nothing has to be saved to go there. Left
   * out, the button submits the form it's in.
   */
  forwardHref?: string;
  /** Whether the form is being sent. */
  loading?: boolean;
  /**
   * Why the step can't be left yet, shown beside the button, which then
   * ignores presses but keeps its place in the tab order, so the reason is
   * read with it. Empty when it can.
   */
  blockedReason?: string;
}

/**
 * One row under the step's last card, as wide as the column: Back at the
 * left, the button that goes on at the right. On a phone they're full width
 * below each other, the one that goes on first, with the reason it can't be
 * pressed under it.
 */
export default function StepActions({
  back = null,
  forwardLabel,
  forwardVariant = 'primary',
  forwardHref = undefined,
  loading = false,
  blockedReason = '',
}: StepActionsProps) {
  const reasonId = useId();
  const blocked = blockedReason !== '';
  const forward = (
    <>
      {forwardLabel}
      <ArrowRight aria-hidden="true" />
    </>
  );
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
      {back && (
        <Button asChild variant="secondary" className="max-sm:w-full">
          <Link href={back.href}>
            <ArrowLeft aria-hidden="true" />
            {back.label}
          </Link>
        </Button>
      )}
      <div className="flex min-w-0 flex-col-reverse gap-3 sm:ml-auto sm:flex-row sm:items-center sm:gap-4">
        {blocked && (
          <p id={reasonId} className="text-sm text-muted-foreground max-sm:text-center">
            {blockedReason}
          </p>
        )}
        {forwardHref !== undefined && !blocked ? (
          <Button asChild variant={forwardVariant} className="max-sm:w-full">
            <Link href={forwardHref}>{forward}</Link>
          </Button>
        ) : (
          <Button
            type={forwardHref === undefined ? 'submit' : 'button'}
            variant={forwardVariant}
            disabled={blocked}
            focusableWhenDisabled
            loading={loading}
            aria-describedby={blocked ? reasonId : undefined}
            className="max-sm:w-full"
          >
            {forward}
          </Button>
        )}
      </div>
    </div>
  );
}
