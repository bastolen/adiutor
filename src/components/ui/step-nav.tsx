/**
 * @file The list of the steps of something done in several pages, like the
 * guided setup (decision 0097), in its sidebar or, on a phone, its sheet. It
 * only draws what it's given: which steps there are and how each stands is
 * decided by its caller.
 */
import { Check, Minus } from 'lucide-react';
import Link from 'next/link';

import cn from '@/lib/cn';

import { currentItem, focusRing } from './styles';

/** A step in the list. */
export interface StepNavItem {
  /** Its key, unique in the list. */
  key: string;
  /** Its number among all steps, counted across the groups. */
  number: number;
  /** Its name. */
  label: string;
  /** Its page, or `null` when it can't be opened: it's plain text then. */
  href: string | null;
  /** How it stands: done, skipped, or left to do. */
  status: 'done' | 'skipped' | 'left';
  /** Whether its page is the one shown. */
  current: boolean;
  /**
   * How it stands in a word ("Done", "Skipped"), for screen readers and on hover, since
   * its mark is a picture; empty when the mark says nothing more than its
   * number.
   */
  state: string;
}

/** A group of steps under one heading. */
export interface StepNavGroup {
  /** Its key, unique in the list. */
  key: string;
  /** Its heading, e.g. "Required". */
  label: string;
  /** Its steps, in order. */
  steps: readonly StepNavItem[];
}

/** Classes of the circle in front of a step's name. */
const markClasses =
  'flex size-5 shrink-0 items-center justify-center rounded-full text-[0.6875rem] leading-none font-semibold tabular-nums';

/**
 * The circle in front of a step's name: a check when it's done, a dash in a
 * dashed circle when it was skipped, else its number, filled for the current
 * step. The current step keeps its number whatever its status, so it still
 * stands out as current. Decorative: the step's
 * link says it's current, and its state is in words beside it.
 *
 * @param props - Component props.
 * @param props.step - The step.
 */
function StepMark({ step }: { step: StepNavItem }) {
  if (step.status === 'done' && !step.current) {
    return (
      <span aria-hidden="true" className={cn(markClasses, 'bg-success-soft text-success')}>
        <Check className="size-3.5" />
      </span>
    );
  }
  if (step.status === 'skipped' && !step.current) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          markClasses,
          'border border-dashed border-border-strong text-muted-foreground',
        )}
      >
        <Minus className="size-3" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        markClasses,
        step.current
          ? 'bg-primary text-primary-foreground'
          : 'border border-border-strong text-muted-foreground',
      )}
    >
      {step.number}
    </span>
  );
}

/**
 * A navigation with the steps under their groups' headings. The step shown
 * is marked `aria-current="step"` and highlighted like the current page in
 * the app's sidebar (outlined in forced-colours mode); one that can't be
 * opened is text, never a link that would be refused.
 *
 * @param props - Component props.
 * @param props.label - Names the navigation, e.g. "Setup steps".
 * @param props.groups - The groups with their steps.
 * @param props.onNavigate - Called after a step is chosen (closes the phone's sheet).
 */
export default function StepNav({
  label,
  groups,
  onNavigate = undefined,
}: {
  label: string;
  groups: readonly StepNavGroup[];
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-5">
        {groups.map((group) => (
          <li key={group.key} className="flex flex-col gap-1">
            <p className="px-2.5 text-xs font-medium text-muted-foreground">{group.label}</p>
            <ol className="flex flex-col gap-0.5">
              {group.steps.map((step) => {
                const classes = cn(
                  'flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm font-medium',
                  currentItem,
                  step.current ? 'bg-muted text-foreground' : 'text-muted-foreground',
                );
                const content = (
                  <>
                    <StepMark step={step} />
                    <span className="min-w-0 flex-1">{step.label}</span>
                    {/* The space keeps the two apart in the name screen readers hear. */}{' '}
                    {step.state && <span className="sr-only">{step.state}</span>}
                  </>
                );
                return (
                  <li key={step.key}>
                    {step.href === null ? (
                      <span
                        // Lets the phone's sheet start on the step shown, though it isn't a link.
                        tabIndex={step.current ? -1 : undefined}
                        aria-current={step.current ? 'step' : undefined}
                        title={step.state || undefined}
                        className={cn(classes, 'outline-none')}
                      >
                        {content}
                      </span>
                    ) : (
                      <Link
                        href={step.href}
                        aria-current={step.current ? 'step' : undefined}
                        title={step.state || undefined}
                        onClick={onNavigate}
                        className={cn(
                          classes,
                          'transition-colors hover:bg-muted hover:text-foreground',
                          focusRing,
                        )}
                      >
                        {content}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ol>
          </li>
        ))}
      </ul>
    </nav>
  );
}
