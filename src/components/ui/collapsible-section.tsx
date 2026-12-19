/**
 * @file A part of a card that folds: a heading line with a chevron, a name
 * and a short note (its progress, "1 of 3 done"), actions at its right, and
 * its content under it, divided from what's above by a line. Used for the
 * sections inside a task's Description card (Checklist, Subtasks, Linked
 * tasks) and the closed milestones on a project's Overview. Each part is a group named by its title alone, so a screen reader
 * says which part a button belongs to, and it marks itself as a card part
 * (`data-card`) with its own heading (`data-card-heading`), so focus lands on
 * it when a control inside is removed (`restoreFocusIfLost`).
 *
 * A client component because its ids come from `useId` (why: "Ids stay unique
 * across pages kept alive" in docs/design.md) and it keeps its fold.
 */
'use client';

import { ChevronRight } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';

import cn from '@/lib/cn';

import { focusRing } from './styles';

/**
 * Props for {@link CollapsibleSection}.
 */
interface CollapsibleSectionProps {
  /** The section's name, which also names its group. */
  title: string;
  /** Short muted text beside the title, e.g. "1 of 3 done"; not part of the group's name. */
  note?: string;
  /** Controls at the right of the heading line, e.g. an "Add item" button. */
  actions?: ReactNode;
  /**
   * Whether the heading folds the section. Defaults to `true`; `false` shows
   * the title as a plain heading with the content always shown, e.g. for a
   * section that has nothing but its form.
   */
  collapsible?: boolean;
  /**
   * Whether it's open, for a caller that keeps the fold itself (with
   * `onOpenChange`). Without it, the section keeps its own fold, which stays
   * while the page is kept alive.
   */
  open?: boolean;
  /** Called when the reader folds or unfolds it, with the new `open`. */
  onOpenChange?: (open: boolean) => void;
  /** Whether it starts open when it keeps its own fold. Defaults to `true`. */
  defaultOpen?: boolean;
  /** The section's content, rendered only while it's open. */
  children: ReactNode;
}

/**
 * One part of a card that folds. The heading is a `h3` holding a button with
 * a chevron, the title and the note (`aria-expanded`, `aria-controls`), which
 * stays focused while folding; the content is left out of the page while
 * it's folded. Not collapsible, the heading is plain text that can still
 * take focus from script (`tabIndex={-1}`), and the content always shows.
 */
export default function CollapsibleSection({
  title,
  note = undefined,
  actions = undefined,
  collapsible = true,
  open: controlledOpen = undefined,
  onOpenChange = undefined,
  defaultOpen = true,
  children,
}: CollapsibleSectionProps) {
  const titleId = useId();
  const contentId = useId();
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const controlled = controlledOpen !== undefined;
  const open = !collapsible || (controlled ? controlledOpen : ownOpen);

  /** Folds or unfolds the section. */
  const toggle = () => {
    if (controlled) {
      onOpenChange?.(!open);
    } else {
      setOwnOpen(!open);
      onOpenChange?.(!open);
    }
  };

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      data-card=""
      className="flex flex-col gap-2 border-t border-border pt-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-semibold text-foreground">
          {collapsible ? (
            <button
              type="button"
              data-card-heading=""
              aria-expanded={open}
              aria-controls={contentId}
              onClick={toggle}
              className={cn(
                '-ml-1 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md pr-2 pl-1 text-left text-sm hover:bg-muted',
                focusRing,
              )}
            >
              <ChevronRight
                aria-hidden="true"
                className={cn('size-4 shrink-0 text-muted-foreground', open && 'rotate-90')}
              />
              <span id={titleId} className="font-semibold text-foreground">
                {title}
              </span>
              {note && <span className="font-normal text-muted-foreground">{note}</span>}
            </button>
          ) : (
            <span data-card-heading="" tabIndex={-1} className={cn('rounded-md', focusRing)}>
              <span id={titleId}>{title}</span>
              {note && <span className="ml-2 font-normal text-muted-foreground">{note}</span>}
            </span>
          )}
        </h3>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div id={contentId} hidden={!open}>
        {open && children}
      </div>
    </div>
  );
}
