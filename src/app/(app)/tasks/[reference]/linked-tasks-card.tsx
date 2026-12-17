/**
 * @file The Linked tasks card of a task's page (decision 0088), after its
 * subtasks: the tasks of the project linked to it, grouped by how as seen
 * from this task (what blocks it, what it blocks, what's related), each as
 * a `TaskLine`. Whoever works on the project links another task of it in a
 * dialog and removes a link. Its text comes from `tasks.detail.links`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import { MAX_TASK_LINKS } from '@/lib/input-rules';
import { formatTaskNumber, type TaskLinkKind } from '@/lib/tasks';
import type { TaskLinkedView, TaskView } from '@/server/tasks';

import { unlinkTaskAction } from './link-actions';
import { LinkTaskDialog } from './link-dialogs';
import TaskLine from './task-line';

/** The number the dialog's hint gives as an example of what to type: another task's. */
const EXAMPLE_NUMBER = 12;

/** The groups in the order the card shows them, as the service orders the links. */
const GROUPS: readonly TaskLinkKind[] = ['blocked_by', 'blocks', 'related'];

/**
 * One group of links: its heading and its tasks, each with Remove for
 * whoever may change the links.
 *
 * @param props - Component props.
 * @param props.task - This task's reference.
 * @param props.kind - How the group's tasks are linked to it.
 * @param props.links - The group's tasks.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 * @param props.changes - Whether the reader may remove links.
 */
function LinkGroup({
  task,
  kind,
  links,
  today,
  changes,
}: {
  task: string;
  kind: TaskLinkKind;
  links: readonly TaskLinkedView[];
  today: string;
  changes: boolean;
}) {
  const t = useTranslations('tasks.detail.links');
  const headingId = `links-${kind}`;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="text-sm font-medium text-muted-foreground">
        {t('group', { kind })}
      </h3>
      <ul className="flex flex-col" aria-labelledby={headingId}>
        {links.map((link) => (
          <li
            key={link.reference}
            className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t border-border py-3 first:border-t-0 first:pt-0"
          >
            <TaskLine task={link} today={today} />
            {changes && (
              <RowAction
                action={unlinkTaskAction}
                fields={{ task, other: link.reference }}
                label={t('remove')}
                ariaLabel={t('removeLabel', { reference: link.reference })}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The Linked tasks card: to whoever works on the project always (with a
 * line saying there are none yet, and Link a task), to everyone else only
 * once the task has links. A task with as many links as it may have says so
 * instead of offering another.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 * @param props.changes - Whether the reader may link and unlink tasks now.
 * @returns The card, or nothing.
 */
export default function LinkedTasksCard({
  task,
  today,
  changes,
}: {
  task: TaskView;
  today: string;
  changes: boolean;
}) {
  const t = useTranslations('tasks.detail.links');
  const { links, reference, project } = task;
  if (links.length === 0 && !changes) {
    return null;
  }
  const full = links.length >= MAX_TASK_LINKS;
  return (
    <Card
      id="links"
      title={t('title')}
      actions={
        changes && !full ? (
          <LinkTaskDialog
            task={reference}
            example={formatTaskNumber(project.key, EXAMPLE_NUMBER)}
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        {links.length === 0 && <p className="text-sm text-muted-foreground">{t('none')}</p>}
        {GROUPS.map((kind) => {
          const group = links.filter((link) => link.kind === kind);
          return group.length === 0 ? null : (
            <LinkGroup
              key={kind}
              task={reference}
              kind={kind}
              links={group}
              today={today}
              changes={changes}
            />
          );
        })}
        {changes && full && (
          <p className="text-sm text-muted-foreground">{t('full', { maximum: MAX_TASK_LINKS })}</p>
        )}
      </div>
    </Card>
  );
}
