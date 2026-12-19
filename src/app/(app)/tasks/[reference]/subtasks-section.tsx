/**
 * @file The Subtasks section of a task's Description card (decision 0088),
 * under its checklist: the tasks of the project it's broken down into, one
 * level deep, each a `TaskLine` (its number, a link to its page, and title,
 * with its due date, its status and who it's assigned to), and how many are
 * done beside its name. Whoever works on the project adds a subtask by its
 * title (or with every detail) in the form the section's "Add subtask"
 * button (or the page's Add menu) opens at the end of the list, and takes
 * one off from its "⋯" menu; an existing task is put under this one from
 * the Add menu. A subtask has no such section: it takes no subtasks. A task
 * without subtasks shows the section only while its form is open
 * (`TaskSection`). Its text comes from `tasks.detail.subtasks`.
 */
import { useTranslations } from 'next-intl';

import { MAX_SUBTASKS } from '@/lib/input-rules';
import { newTaskPath, subtaskProgress } from '@/lib/tasks';
import type { TaskSubtaskView, TaskView } from '@/server/tasks';

import TaskLine from '../../_tasks/task-line';
import { QuickAddSubtask, SubtaskMenu } from './add-subtask';
import { TaskSection } from './task-sections';

/** The number the dialog's hint gives as an example of what to type: another task's. */
export const EXAMPLE_NUMBER = 12;

/**
 * A subtask's line (`TaskLine`), with the "⋯" menu that takes it off for
 * whoever may.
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
  return (
    <li className="flex items-start gap-2">
      <TaskLine task={subtask} today={today} />
      {changes && <SubtaskMenu task={parent} subtask={subtask.reference} />}
    </li>
  );
}

/**
 * The Subtasks section, for a task that isn't a subtask itself. With
 * subtasks, its heading folds it (folded at first once none is left to do:
 * all done or cancelled) and says how many are done, leaving the cancelled
 * ones out; whoever may add one gets "Add subtask", which opens the form at
 * the end of the list, or, once the task holds as many as it may, a line
 * saying so instead. Without subtasks it shows only while its form is open.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 * @param props.changes - Whether the reader may add and remove subtasks now.
 * @returns The section, or nothing for a subtask.
 */
export default function SubtasksSection({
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
  if (task.parent !== null) {
    return null;
  }
  const progress = subtaskProgress(subtasks.map(({ status }) => status));
  const full = subtasks.length >= MAX_SUBTASKS;
  const adds = changes && !full;
  return (
    <TaskSection
      name="subtasks"
      title={t('title')}
      // Every subtask cancelled: nothing to count.
      note={progress.total > 0 ? t('progress', { ...progress }) : ''}
      count={subtasks.length}
      startsFolded={subtasks.length > 0 && progress.done === progress.total}
      addLabel={adds ? t('addSubtask') : null}
      form={
        adds ? (
          <QuickAddSubtask task={reference} detailsHref={newTaskPath(project.key, reference)} />
        ) : null
      }
    >
      <ul className="flex flex-col gap-1" aria-label={t('listLabel')}>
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
      {changes && full && (
        <p className="pt-2 text-sm text-muted-foreground">{t('full', { maximum: MAX_SUBTASKS })}</p>
      )}
    </TaskSection>
  );
}
