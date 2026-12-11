/**
 * @file A tag as the staff see it (decision 0073): its name in a badge of
 * the tone the staff chose. Every screen that shows a tag uses it, so a tag
 * looks the same wherever it appears. The name is the staff's own, so it
 * needs no message.
 */
import type { ReactNode } from 'react';

import Badge from '@/components/ui/badge';
import type { TagTone } from '@/lib/requests';

/** Props for {@link TagBadge}. */
interface TagBadgeProps {
  /**
   * The tag's name: its text, or that text with the part a search matched
   * marked (a select's list).
   */
  name: ReactNode;
  /** Its tone. */
  tone: TagTone;
  /** Let a long name wrap onto more lines in a narrow place (`Badge`'s `wrap`). */
  wrap?: boolean;
}

/**
 * A tag's badge. Its name always shows, so its tone never carries meaning
 * by itself.
 */
export default function TagBadge({ name, tone, wrap = false }: TagBadgeProps) {
  return (
    <Badge tagTone={tone} wrap={wrap}>
      <span className="wrap-anywhere">{name}</span>
    </Badge>
  );
}
