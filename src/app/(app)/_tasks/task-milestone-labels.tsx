/**
 * @file What a task says of its milestone and its labels in a list: the
 * milestone's name with a flag, and the labels as badges (`LabelBadge`),
 * under the task's title in the Tasks table and My tasks, and the labels on
 * a board's card. Both are read-only text for everyone who reads the task;
 * their text comes from `tasks`.
 */
import { Flag } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { TaskLabelView, TaskMilestoneView } from '@/server/tasks';

import LabelBadge from '../_projects/label-badge';

/**
 * A task's labels as a row of badges that wraps, each with its name, and a
 * hidden "Labels:" before them for screen readers. Nothing when there are
 * none.
 *
 * @param props - Component props.
 * @param props.labels - The task's labels.
 */
export function TaskLabelBadges({ labels }: { labels: readonly TaskLabelView[] }) {
  const t = useTranslations('tasks.labels');
  if (labels.length === 0) {
    return null;
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className="sr-only">{t('label')}</span>
      {labels.map(({ key, name, tone }) => (
        <LabelBadge key={key} name={name} tone={tone} wrap />
      ))}
    </span>
  );
}

/**
 * The milestone a task is in: its name with a flag, and "(closed)" when
 * it's closed, with a hidden "Milestone:" before it for screen readers.
 * Nothing for a task in none.
 *
 * @param props - Component props.
 * @param props.milestone - The task's milestone, or `null`.
 */
export function TaskMilestoneNote({ milestone }: { milestone: TaskMilestoneView | null }) {
  const t = useTranslations('tasks');
  if (!milestone) {
    return null;
  }
  return (
    <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <Flag aria-hidden="true" className="size-3 shrink-0" />
      <span className="sr-only">{t('milestone.label')}</span>
      <span className="wrap-anywhere">
        {milestone.closed ? t('list.closedMilestone', { name: milestone.name }) : milestone.name}
      </span>
    </span>
  );
}
