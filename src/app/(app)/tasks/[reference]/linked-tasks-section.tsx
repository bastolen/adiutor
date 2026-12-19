/**
 * @file The Linked tasks section of a task's Description card (decision
 * 0088), after its subtasks: the tasks of the project linked to it, grouped
 * by how as seen from this task (what blocks it, what it blocks, what's
 * related), each a `TaskLine`, and how many there are beside its name. It
 * shows only once the task has links. Whoever works on the project links
 * another task from the section's "Link task" button (or the page's Add
 * menu), which opens the dialog, and removes a link from its line's "⋯"
 * menu. Its text comes from `tasks.detail.links`.
 */
import { useTranslations } from 'next-intl';

import RowMenu from '@/components/ui/row-menu';
import { MAX_TASK_LINKS } from '@/lib/input-rules';
import { formatTaskNumber, type TaskLinkKind } from '@/lib/tasks';
import type { TaskLinkedView, TaskView } from '@/server/tasks';

import TaskLine from '../../_tasks/task-line';
import { unlinkTaskAction } from './link-actions';
import { LinkTaskButton } from './link-dialogs';
import { TaskSection } from './task-sections';

/** The number the dialog's hint gives as an example of what to type: another task's. */
const EXAMPLE_NUMBER = 12;

/** The groups in the order the section shows them, as the service orders the links. */
const GROUPS: readonly TaskLinkKind[] = ['blocked_by', 'blocks', 'related'];

/**
 * One group of links: its small heading and its tasks, each with the "⋯"
 * menu that removes its link for whoever may change the links. When a line
 * goes, focus moves to the section's heading (`RowMenu`), or to the
 * Description card's when the section went with it (`TaskSection`).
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
    <div className="flex flex-col gap-1">
      <h4 id={headingId} className="text-xs font-medium text-muted-foreground">
        {t('group', { kind })}
      </h4>
      <ul className="flex flex-col gap-1" aria-labelledby={headingId}>
        {links.map((link) => (
          <li key={link.reference} className="flex items-start gap-2">
            <TaskLine task={link} today={today} />
            {changes && (
              <RowMenu
                label={t('actionsFor', { reference: link.reference })}
                items={[
                  {
                    key: 'remove',
                    label: t('remove'),
                    action: unlinkTaskAction,
                    fields: { task, other: link.reference },
                  },
                ]}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The Linked tasks section, once the task has links: open at first, its
 * heading folds it and says how many there are, and whoever may link
 * another gets "Link task" beside it, or, once the task holds as many links
 * as it may, a line saying so after the list. Without links it shows
 * nothing: the page's Add menu links the first one.
 *
 * @param props - Component props.
 * @param props.task - The task, as its reader gets it.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 * @param props.changes - Whether the reader may link and unlink tasks now.
 * @returns The section, or nothing.
 */
export default function LinkedTasksSection({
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
  const full = links.length >= MAX_TASK_LINKS;
  return (
    <TaskSection
      name="links"
      title={t('title')}
      note={t('count', { count: links.length })}
      count={links.length}
      startsFolded={false}
      action={
        changes && !full ? (
          <LinkTaskButton
            task={reference}
            example={formatTaskNumber(project.key, EXAMPLE_NUMBER)}
          />
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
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
      </div>
      {changes && full && (
        <p className="pt-2 text-sm text-muted-foreground">
          {t('full', { maximum: MAX_TASK_LINKS })}
        </p>
      )}
    </TaskSection>
  );
}
