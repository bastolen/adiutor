/**
 * @file The heading of one step of something done in several pages, like the
 * guided setup (decision 0097): where the step is in the whole, its title
 * and what it's for.
 */
'use client';

import { CircleCheck } from 'lucide-react';
import { type ReactNode, useEffect, useRef } from 'react';

import cn from '@/lib/cn';

import ProgressBar from './progress-bar';
import { readableWidth } from './styles';

/** Props for {@link StepHeader}. */
interface StepHeaderProps {
  /** Where the step is, in words, e.g. "Step 2 of 3 · Required"; once all are done, that they are. */
  position: string;
  /** How far along the step is, for the bar; left out once every step is done, for a check instead. */
  progress?: {
    /** The step's number. */
    step: number;
    /** How many steps there are. */
    total: number;
  } | null;
  /** The page's `h1`. */
  title: string;
  /** What the step is for. */
  intro: string;
  /** Controls at its right, where a `PageHeader` has its actions, e.g. a way to leave. */
  actions?: ReactNode;
}

/**
 * The step's position, its `h1` and its intro, like a `PageHeader`. Below
 * `lg`, where the list of steps is behind a button, a thin bar between the
 * position and the title shows how far along it is (decorative: the position
 * says it in words). After the last step, a check stands before the words
 * instead.
 *
 * The title takes focus when the step is shown, also when the browser comes
 * back to a page kept alive: going to the next step replaces the page under
 * the button that was pressed, so a keyboard or screen reader user starts at
 * the new step's top. Not when the address has an anchor: the card it names
 * takes focus then (`AnchoredSection`).
 */
export default function StepHeader({
  position,
  progress = null,
  title,
  intro,
  actions = null,
}: StepHeaderProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (window.location.hash === '') {
      headingRef.current?.focus({ preventScroll: true });
    }
  }, []);

  return (
    <div className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {progress ? (
          <>
            <p className="text-sm font-medium text-muted-foreground">{position}</p>
            <ProgressBar
              value={progress.step}
              max={progress.total}
              className="mt-1 mb-2 h-1.5 border-0 lg:hidden"
            />
          </>
        ) : (
          <p className="flex items-center gap-1.5 text-sm font-medium text-success">
            <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
            {position}
          </p>
        )}
        <h1
          ref={headingRef}
          // Focusable from script only (see above), so it needs no ring: nothing can be done with it.
          tabIndex={-1}
          className="w-fit text-2xl font-semibold text-foreground outline-none"
        >
          {title}
        </h1>
        <p className={cn('text-sm text-muted-foreground', readableWidth)}>{intro}</p>
      </div>
      {actions}
    </div>
  );
}
