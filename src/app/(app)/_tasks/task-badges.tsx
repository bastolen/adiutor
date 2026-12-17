/**
 * @file The labels of a project's task (decision 0088): its status, its
 * priority and its due date. Every screen shows them with these components
 * (the Tasks table, the task's page), so each keeps one tone and one wording
 * wherever a task appears. Their text comes from the `tasks` namespace.
 */
import { useLocale, useTranslations } from 'next-intl';

import Badge, { type BadgeTone } from '@/components/ui/badge';
import { formatCalendarDay } from '@/lib/format';
import { isOverdue, type TaskPriority, type TaskStatus } from '@/lib/tasks';

/**
 * The tone of each status: a task waiting for someone to look at it asks
 * for attention, a done one is finished, and the others are just where it
 * is.
 */
const STATUS_TONES: Record<TaskStatus, BadgeTone> = {
  todo: 'neutral',
  in_progress: 'neutral',
  in_review: 'warning',
  done: 'success',
  cancelled: 'neutral',
};

/** The tone of each priority: only a high one stands out, as with requests. */
const PRIORITY_TONES: Record<TaskPriority, BadgeTone> = {
  low: 'neutral',
  normal: 'neutral',
  high: 'warning',
};

/**
 * A task's status, the same for every reader.
 *
 * @param props - Component props.
 * @param props.status - The status.
 * @param props.wrap - Let a long status wrap, in a narrow place like the Status column of the
 *   Tasks table at tablet width.
 */
export function TaskStatusBadge({ status, wrap = false }: { status: TaskStatus; wrap?: boolean }) {
  const t = useTranslations('tasks.status');
  return (
    <Badge tone={STATUS_TONES[status]} wrap={wrap}>
      {t('label', { status })}
    </Badge>
  );
}

/**
 * A task's priority. On its own it says what it is ("High priority"); next
 * to a label that says so already (the Priority column), `short` leaves
 * that out ("High").
 *
 * @param props - Component props.
 * @param props.priority - The priority.
 * @param props.short - Leave "priority" out of the label.
 */
export function TaskPriorityBadge({
  priority,
  short = false,
}: {
  priority: TaskPriority;
  short?: boolean;
}) {
  const t = useTranslations('tasks.priority');
  return (
    <Badge tone={PRIORITY_TONES[priority]}>
      {short ? t('label', { priority }) : t('badge', { priority })}
    </Badge>
  );
}

/**
 * A task's due date, a day of the calendar that belongs to no zone, with
 * its weekday. A task that's overdue (`isOverdue`: due before today and
 * still worked on) says so in the danger tone, so it never rests on colour
 * alone. On its own it says what the date is ("Due Fri, Dec 18, 2026");
 * under a heading that says so already (the Due column), `short` leaves
 * that out.
 *
 * @param props - Component props.
 * @param props.due - The due date, `YYYY-MM-DD`.
 * @param props.status - The task's status: a closed task is never overdue.
 * @param props.today - Today in the reader's time zone (`todayIn`).
 * @param props.short - Leave "Due" out of the label.
 * @param props.wrap - Let the label wrap, in a narrow place like under a task's title in the
 *   Tasks table beside a sidebar.
 */
export function TaskDueBadge({
  due,
  status,
  today,
  short = false,
  wrap = false,
}: {
  due: string;
  status: TaskStatus;
  today: string;
  short?: boolean;
  wrap?: boolean;
}) {
  const t = useTranslations('tasks.due');
  const locale = useLocale();
  const overdue = isOverdue(due, status, today);
  const words = { overdue: overdue ? 'yes' : 'no', date: formatCalendarDay(due, locale) };
  return (
    <Badge tone={overdue ? 'danger' : 'neutral'} wrap={wrap}>
      {short ? t('short', words) : t('badge', words)}
    </Badge>
  );
}
