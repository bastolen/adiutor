/**
 * @file Another task as a line in one of a task page's cards (its subtasks,
 * its linked tasks; decision 0088): its number (a link to its page) and
 * title, and under them its status, its due date (overdue said in words
 * too) and who it's assigned to. Its text comes from `tasks.detail.line`.
 */
import { useLocale, useTranslations } from 'next-intl';

import TextLink from '@/components/ui/text-link';
import { formatList } from '@/lib/format';
import { taskPath } from '@/lib/tasks';
import type { TaskSubtaskView } from '@/server/tasks';

import { TaskDueBadge, TaskStatusBadge } from '../../_tasks/task-badges';
import { TaskPeopleAvatars, useTaskPersonName } from '../../_tasks/task-person';

/** The most avatars a line shows of who the task is assigned to; a block after them says how many more. */
const MAX_AVATARS = 3;

/**
 * A task's number and title, with its status, due date and assignees under them.
 *
 * @param props - Component props.
 * @param props.task - The task, as the page gets it.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 */
export default function TaskLine({ task, today }: { task: TaskSubtaskView; today: string }) {
  const t = useTranslations('tasks.detail.line');
  const locale = useLocale();
  const nameOf = useTaskPersonName();
  const { reference, assignees } = task;
  const shown = assignees.slice(0, MAX_AVATARS);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="text-sm wrap-anywhere text-foreground">
        <TextLink href={taskPath(reference)} className="font-mono">
          {reference}
        </TextLink>{' '}
        {task.title}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <TaskStatusBadge status={task.status} wrap />
        {task.dueOn && <TaskDueBadge due={task.dueOn} status={task.status} today={today} wrap />}
        {assignees.length > 0 && (
          <>
            <TaskPeopleAvatars
              people={shown}
              more={
                assignees.length > shown.length
                  ? t('moreAssignees', { count: assignees.length - shown.length })
                  : null
              }
            />
            <span className="sr-only">
              {t('assignedTo', { names: formatList(assignees.map(nameOf), locale) })}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
