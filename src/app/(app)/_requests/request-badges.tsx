/**
 * @file The labels of a request: its status, that it was reopened, its type,
 * its priority and its SLA deadlines that ask for attention. Every screen shows them with these components, so each
 * one keeps one tone and one wording wherever a request appears. Their text
 * comes from the `requests` namespace; a type's name is the staff's own.
 */
import { useTranslations } from 'next-intl';

import Badge, { type BadgeTone } from '@/components/ui/badge';
import type { RequestAudience, RequestPriority, RequestStatus } from '@/lib/requests';
import type { DeadlineLabel } from '@/lib/slas';

/**
 * The tone of each status: a request that waits for the company asks for
 * attention, a done one is finished, and the others are just where it is.
 */
const STATUS_TONES: Record<RequestStatus, BadgeTone> = {
  open: 'neutral',
  todo: 'neutral',
  in_progress: 'neutral',
  waiting: 'warning',
  proposed: 'warning',
  done: 'success',
  cancelled: 'neutral',
};

/**
 * The tone of each deadline label: one that's due soon asks for attention, an
 * overdue or missed one is late, and a paused one is just where it is.
 */
export const DEADLINE_TONES: Record<DeadlineLabel['status'], BadgeTone> = {
  due_soon: 'warning',
  overdue: 'danger',
  missed: 'danger',
  paused: 'neutral',
};

/** The tone of each priority: only a high one stands out. */
const PRIORITY_TONES: Record<RequestPriority, BadgeTone> = {
  low: 'neutral',
  normal: 'neutral',
  high: 'warning',
};

/**
 * A request's status, worded for whoever reads it: a request that waits for
 * the company is "Waiting for your reply" to those who can reply.
 *
 * @param props - Component props.
 * @param props.status - The status.
 * @param props.audience - Who reads it.
 * @param props.wrap - Let a long status wrap, in a narrow place like a card on the board or the
 *   Status column of a list of requests at tablet width.
 */
export function StatusBadge({
  status,
  audience,
  wrap = false,
}: {
  status: RequestStatus;
  audience: RequestAudience;
  wrap?: boolean;
}) {
  const t = useTranslations('requests');
  return (
    <Badge tone={STATUS_TONES[status]} wrap={wrap}>
      {t('status', { status, audience })}
    </Badge>
  );
}

/**
 * Says that a request was done or cancelled before and is worked on again.
 */
export function ReopenedBadge() {
  const t = useTranslations('requests');
  return <Badge tone="warning">{t('reopened')}</Badge>;
}

/**
 * A request's type, by the name the staff gave it.
 *
 * @param props - Component props.
 * @param props.name - The type's name.
 * @param props.wrap - Let a long name wrap onto more lines in a narrow place (`Badge`'s `wrap`).
 */
export function TypeBadge({ name, wrap = false }: { name: string; wrap?: boolean }) {
  return <Badge wrap={wrap}>{name}</Badge>;
}

/**
 * A request's priority, which only the staff see. On its own it says what it
 * is ("High priority"); next to a label that says so already, `short` leaves
 * that out ("High").
 *
 * @param props - Component props.
 * @param props.priority - The priority.
 * @param props.short - Leave "priority" out of the label.
 */
export function PriorityBadge({
  priority,
  short = false,
}: {
  priority: RequestPriority;
  short?: boolean;
}) {
  const t = useTranslations('requests');
  return (
    <Badge tone={PRIORITY_TONES[priority]}>
      {short ? t('priority', { priority }) : t('priorityBadge', { priority })}
    </Badge>
  );
}

/**
 * One of a request's SLA deadlines that asks for attention or stands still,
 * for everyone who reads the request (decision 0061). On its own it names the
 * deadline ("Response overdue"); in the deadline's own row, `short` leaves
 * that out ("Overdue").
 *
 * @param props - Component props.
 * @param props.label - Which deadline, and how it stands.
 * @param props.short - Leave the deadline's name out of the label.
 */
export function DeadlineBadge({ label, short = false }: { label: DeadlineLabel; short?: boolean }) {
  const t = useTranslations('requests');
  return (
    <Badge tone={DEADLINE_TONES[label.status]}>
      {short
        ? t('deadline.status', { status: label.status })
        : t('deadline.label', { kind: label.kind, status: label.status })}
    </Badge>
  );
}
