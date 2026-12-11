/**
 * @file Small label for statuses, roles and tags. Always carries text, so
 * meaning never depends on colour alone. A status keeps the same tone on
 * every screen (`badge-tones.test.ts` checks it); a tag is shown in the tone
 * the staff chose for it.
 */
import type { ReactNode } from 'react';

import cn from '@/lib/cn';
import type { TagTone } from '@/lib/requests';

/** Classes per badge tone. */
const toneClasses = {
  /** Neutral information, e.g. a role. */
  neutral: 'border-border bg-muted text-foreground',
  /** Something good or active. */
  success: 'border-transparent bg-success-soft text-success',
  /** Something that needs attention, e.g. expired. */
  warning: 'border-transparent bg-warning-soft text-warning',
  /** Something stopped or failed, e.g. deactivated or revoked. */
  danger: 'border-transparent bg-danger-soft text-danger',
  /** Brand emphasis, e.g. the staff. */
  brand: 'border-transparent bg-primary text-primary-foreground',
  /**
   * Outlined in the accent colour links use, for what's about the viewer,
   * e.g. "You" on their own row in a table of people.
   */
  accent: 'border-highlight bg-transparent text-highlight',
} as const;

/** A badge tone. */
export type BadgeTone = keyof typeof toneClasses;

/**
 * Classes per tag tone (decision 0073): a grey tag looks like a neutral
 * badge, the others have a fill and text of their own, apart from the
 * status colours.
 */
const tagToneClasses: Record<TagTone, string> = {
  grey: toneClasses.neutral,
  blue: 'border-transparent bg-tag-blue-soft text-tag-blue',
  green: 'border-transparent bg-tag-green-soft text-tag-green',
  yellow: 'border-transparent bg-tag-yellow-soft text-tag-yellow',
  red: 'border-transparent bg-tag-red-soft text-tag-red',
  purple: 'border-transparent bg-tag-purple-soft text-tag-purple',
};

/**
 * The colour classes of a tag tone: its fill, text and border, for a badge
 * or a sample of the tone.
 *
 * @param tone - The tone.
 * @returns Its classes.
 */
export function tagToneClassName(tone: TagTone): string {
  return tagToneClasses[tone];
}

/**
 * Props for {@link Badge}.
 */
interface BadgeProps {
  /** Colour meaning. Defaults to `neutral`. */
  tone?: BadgeTone;
  /** A tag's tone, for a badge that shows a tag; it takes the place of `tone`. */
  tagTone?: TagTone;
  /** The label. */
  children: ReactNode;
  /**
   * Let a long label wrap onto more lines in a narrow place (a card on the
   * board, a table's column at tablet width) instead of running past its edge
   * or widening the table. Badges stay on one line otherwise.
   */
  wrap?: boolean;
}

/**
 * A small rounded label.
 */
export default function Badge({
  tone = 'neutral',
  tagTone = undefined,
  children,
  wrap = false,
}: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium',
        wrap ? 'max-w-full text-left' : 'whitespace-nowrap',
        tagTone ? tagToneClasses[tagTone] : toneClasses[tone],
      )}
    >
      {children}
    </span>
  );
}
