/**
 * @file The buttons under one step of something done in several pages, like
 * the guided setup (decision 0097): back, the button that goes on and, where
 * it can be, one that skips the step.
 *
 * A client component because its ids come from `useId` (why: "Ids stay unique
 * across pages kept alive" in docs/design.md).
 */
'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';

import Button, { type ButtonProps } from './button';

/** What a submit button sends, and whether its form is being sent (`whileRunning`). */
type SubmitProps = Pick<ButtonProps, 'name' | 'value' | 'loading' | 'disabled'>;

/** Props for {@link StepActions}. */
interface StepActionsProps {
  /** The step before, or `null` when there's none to go back to. */
  back?: { href: string; label: string } | null;
  /** The text of the button that goes on. */
  forwardLabel: string;
  /**
   * The next step's page, when nothing has to be saved to go there. Left
   * out, the button submits the form it's in.
   */
  forwardHref?: string;
  /** Whether the form is being sent. */
  loading?: boolean;
  /** What the button that goes on sends, when there's a second one beside it. */
  forwardProps?: SubmitProps;
  /** A second button that submits the form, before the one that goes on, e.g. to skip the step. */
  skip?: (SubmitProps & { label: string }) | null;
  /**
   * Why the step can't be left yet, shown beside the button, which then
   * ignores presses but keeps its place in the tab order, so the reason is
   * read with it. Empty when it can.
   */
  blockedReason?: string;
}

/**
 * One row under the step's last card, as wide as the column: Back at the
 * left, the button that goes on at the right, after the one that skips the
 * step. On a phone they're full width below each other, the one that goes on
 * first, with the reason it can't be pressed under it.
 */
export default function StepActions({
  back = null,
  forwardLabel,
  forwardHref = undefined,
  loading = false,
  forwardProps = {},
  skip = null,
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
        {skip && (
          <Button
            type="submit"
            variant="secondary"
            name={skip.name}
            value={skip.value}
            disabled={skip.disabled}
            loading={skip.loading}
            className="max-sm:w-full"
          >
            {skip.label}
          </Button>
        )}
        {forwardHref !== undefined && !blocked ? (
          <Button asChild className="max-sm:w-full">
            <Link href={forwardHref}>{forward}</Link>
          </Button>
        ) : (
          <Button
            type={forwardHref === undefined ? 'submit' : 'button'}
            name={forwardProps.name}
            value={forwardProps.value}
            disabled={blocked || forwardProps.disabled}
            focusableWhenDisabled={blocked}
            loading={loading || forwardProps.loading}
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
