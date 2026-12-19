/**
 * @file Another task as a line, shared by a task's page (its subtasks, its
 * linked tasks) and a project's overview (its overdue tasks; decision 0088):
 * its number (a link to its page) and title, then its due date (overdue said
 * in words too), its status and who it's assigned to, on one line that
 * wraps on a narrow screen. The line's actions (a "⋯" menu, a Remove button)
 * sit beside it, in the caller's `li`. Its text comes from
 * `tasks.detail.line`.
 */
import { useLocale, useTranslations } from 'next-intl';

import TextLink from '@/components/ui/text-link';
import { formatList } from '@/lib/format';
import { taskPath } from '@/lib/tasks';
import type { TaskSubtaskView } from '@/server/tasks';

import { TaskDueBadge, TaskStatusBadge } from './task-badges';
import { TaskPeopleAvatars, useTaskPersonName } from './task-person';

/** The most avatars a line shows of who the task is assigned to; a block after them says how many more. */
const MAX_AVATARS = 3;

/**
 * A task's number and title, followed by its due date, status and assignees.
 * It fills the room its row leaves beside the line's actions.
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
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 py-1">
      <p className="min-w-0 flex-1 basis-56 text-sm wrap-anywhere text-foreground">
        <TextLink href={taskPath(reference)} className="font-mono">
          {reference}
        </TextLink>{' '}
        {task.title}
      </p>
      {task.dueOn && <TaskDueBadge due={task.dueOn} status={task.status} today={today} wrap />}
      <TaskStatusBadge status={task.status} wrap />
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
  );
}
