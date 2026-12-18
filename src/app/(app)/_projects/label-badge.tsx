/**
 * @file A project's label as everyone who reads the project sees it (decision
 * 0088): its name in a badge of the tone it was given, looking as a request's
 * tag does (`TagBadge`, the same tones). Every screen that shows a label uses
 * it. The name is the project's own, so it needs no message.
 */
import type { ReactNode } from 'react';

import Badge from '@/components/ui/badge';
import type { LabelTone } from '@/lib/projects';

/** Props for {@link LabelBadge}. */
interface LabelBadgeProps {
  /** The label's name: its text, or that text with a match marked. */
  name: ReactNode;
  /** Its tone. */
  tone: LabelTone;
  /** Let a long name wrap onto more lines in a narrow place (`Badge`'s `wrap`). */
  wrap?: boolean;
}

/**
 * A label's badge. Its name always shows, so its tone never carries meaning
 * by itself.
 */
export default function LabelBadge({ name, tone, wrap = false }: LabelBadgeProps) {
  return (
    <Badge tagTone={tone} wrap={wrap}>
      <span className="wrap-anywhere">{name}</span>
    </Badge>
  );
}
