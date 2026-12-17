/**
 * @file The Subtasks card of a task's page (decision 0088), between its
 * checklist and its activity: the tasks of the project it's broken down
 * into, one level deep, each by its number (a link to its page) and title,
 * with its status, its due date and who it's assigned to, and how many of
 * them are done. Whoever works on the project adds a subtask by its title or
 * with every detail, puts an existing task under this one by its number, and
 * takes one off. A subtask has no card: it takes no subtasks. Its text comes
 * from `tasks.detail.subtasks`.
 */
import { useLocale, useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import TextLink from '@/components/ui/text-link';
import { formatList } from '@/lib/format';
import { MAX_SUBTASKS } from '@/lib/input-rules';
import { formatTaskNumber, newTaskPath, subtaskProgress, taskPath } from '@/lib/tasks';
import type { TaskSubtaskView, TaskView } from '@/server/tasks';

import { TaskDueBadge, TaskStatusBadge } from '../../_tasks/task-badges';
import { TaskPeopleAvatars, useTaskPersonName } from '../../_tasks/task-person';
import { AddExistingSubtask, QuickAddSubtask } from './add-subtask';
import { removeSubtaskAction } from './subtask-actions';

/** The number the dialog's hint gives as an example of what to type: another task's. */
export const EXAMPLE_NUMBER = 12;

/** The most avatars a subtask shows of who it's assigned to; a block after them says how many more. */
const MAX_AVATARS = 3;

/**
 * A subtask's line: its number and title, and under them its status, its
 * due date (overdue said in words too) and who it's assigned to, with
 * Remove for whoever may take it off.
 *
 * @param props - Component props.
 * @param props.parent - The parent's reference.
 * @param props.subtask - The subtask.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 * @param props.changes - Whether the reader may take it off.
 */
function SubtaskItem({
  parent,
  subtask,
  today,
  changes,
}: {
  parent: string;
  subtask: TaskSubtaskView;
  today: string;
  changes: boolean;
}) {
  const t = useTranslations('tasks.detail.subtasks');
  const locale = useLocale();
  const nameOf = useTaskPersonName();
  const { reference, assignees } = subtask;
  const shown = assignees.slice(0, MAX_AVATARS);
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t border-border py-3 first:border-t-0 first:pt-0">
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-sm wrap-anywhere text-foreground">
          <TextLink href={taskPath(reference)} className="font-mono">
            {reference}
          </TextLink>{' '}
          {subtask.title}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <TaskStatusBadge status={subtask.status} wrap />
          {subtask.dueOn && (
            <TaskDueBadge due={subtask.dueOn} status={subtask.status} today={today} wrap />
          )}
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
      {changes && (
        <RowAction
          action={removeSubtaskAction}
          fields={{ task: parent, subtask: reference }}
          label={t('remove')}
          ariaLabel={t('removeLabel', { reference })}
        />
      )}
    </li>
  );
}

/**
 * The Subtasks card, for a task that isn't a subtask itself: to whoever
 * works on the project always (with a line saying there are none yet, and
 * the controls that add one), to everyone else only once it has subtasks.
 * Its description says how many are done, leaving the cancelled ones out.
 * A task with as many subtasks as it may have says so instead of the
 * controls that add one.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 * @param props.changes - Whether the reader may add and remove subtasks now.
 * @returns The card, or nothing.
 */
export default function SubtasksCard({
  task,
  today,
  changes,
}: {
  task: TaskView;
  today: string;
  changes: boolean;
}) {
  const t = useTranslations('tasks.detail.subtasks');
  const { subtasks, reference, project } = task;
  if (task.parent !== null || (subtasks.length === 0 && !changes)) {
    return null;
  }
  const progress = subtaskProgress(subtasks.map(({ status }) => status));
  const full = subtasks.length >= MAX_SUBTASKS;
  return (
    <Card
      id="subtasks"
      title={t('title')}
      description={progress.total > 0 ? t('progress', { ...progress }) : undefined}
      actions={
        changes && !full ? (
          <AddExistingSubtask
            task={reference}
            example={formatTaskNumber(project.key, EXAMPLE_NUMBER)}
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {subtasks.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('none')}</p>
        ) : (
          <ul className="flex flex-col" aria-label={t('listLabel')}>
            {subtasks.map((subtask) => (
              <SubtaskItem
                key={subtask.reference}
                parent={reference}
                subtask={subtask}
                today={today}
                changes={changes}
              />
            ))}
          </ul>
        )}
        {changes &&
          (full ? (
            <p className="text-sm text-muted-foreground">{t('full', { maximum: MAX_SUBTASKS })}</p>
          ) : (
            <div className="border-t border-border pt-4">
              <QuickAddSubtask task={reference} detailsHref={newTaskPath(project.key, reference)} />
            </div>
          ))}
      </div>
    </Card>
  );
}
