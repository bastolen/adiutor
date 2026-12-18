/**
 * @file The head and the rows of a table of tasks (decision 0088), shared by
 * a project's Tasks table and My tasks, so a task looks the same in both:
 * its title as the link over the whole row, its number under it, its
 * milestone and labels, where a search found it, and its status, priority, due date and last activity in
 * columns of their own from the widths where they fit, under the title
 * below them. A project's Tasks table adds who each task is assigned to: a
 * row of avatars in a column of its own from tablet width, under the title
 * below it; to keep the title its room, its due date then has a column only
 * from 1536px. My tasks adds each task's project instead: under the number,
 * and in a column of its own from 1536px, where the table has its full
 * width. Their text comes from `tasks.list`, and the labels' from `tasks`.
 */
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import RelativeTime from '@/components/ui/relative-time';
import RowLink from '@/components/ui/row-link';
import { Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import cn from '@/lib/cn';
import { formatList } from '@/lib/format';
import type { TableLinks } from '@/lib/tables/page-url';
import type { TaskSort } from '@/lib/tables/tables';
import { projectTasksPath, taskPath } from '@/lib/tasks';
import type { MyTaskProject, TaskListItem, TaskPerson } from '@/server/tasks';

import { TaskDueBadge, TaskPriorityBadge, TaskStatusBadge } from './task-badges';
import { TaskLabelBadges, TaskMilestoneNote } from './task-milestone-labels';
import { TaskPeopleAvatars, useTaskPersonName } from './task-person';
import TaskSearchFound from './task-search-found';

/**
 * A task as a table of tasks shows it: a project's Tasks table gets who it's
 * assigned to, My tasks doesn't (the reader is).
 */
export type TaskTableItem = Omit<TaskListItem, 'assignees'> & {
  /** Who it's assigned to, in a project's Tasks table; left out in My tasks. */
  assignees?: readonly TaskPerson[];
};

/**
 * The classes of the due date's column: from 1280px, or, in a table that
 * also shows who each task is assigned to, from 1536px, so the title keeps
 * its room at 1280px (942px for the table).
 *
 * @param withAssignees - Whether the table shows who each task is assigned to.
 * @returns The column's classes.
 */
const dueColumn = (withAssignees: boolean) =>
  withAssignees ? 'hidden 2xl:table-cell' : 'hidden xl:table-cell';

/**
 * The head of a table of tasks. The column a table is sorted by has
 * `aria-sort`; the Sort menu sorts it.
 *
 * @param props - Component props.
 * @param props.table - The table's links, for which column it's sorted by.
 * @param props.withProject - Whether the rows name their project (My tasks).
 * @param props.withAssignees - Whether the rows show who they're assigned to (a project's Tasks
 *   table).
 */
export function TaskTableHead({
  table,
  withProject = false,
  withAssignees = false,
}: {
  table: TableLinks<TaskSort>;
  withProject?: boolean;
  withAssignees?: boolean;
}) {
  const t = useTranslations('tasks.list.columns');
  return (
    <thead>
      <tr>
        {/* Sorting by when tasks were created is sorting by their numbers. */}
        <Th aria-sort={table.ariaSort('created')}>{t('task')}</Th>
        {/* Across projects, the project has a column of its own on a wide screen, from the width
            at which the table has its full 1198px; below that it's under the number. */}
        {withProject && <Th className="hidden 2xl:table-cell">{t('project')}</Th>}
        {/* Below tablet width the status, priority and activity go under the title. */}
        <Th className="hidden md:table-cell">{t('status')}</Th>
        <Th aria-sort={table.ariaSort('priority')} className="hidden md:table-cell">
          {t('priority')}
        </Th>
        {/* Below 1280px, where the content is narrowest, the due date goes under the title too,
            so the title keeps its room; below 1536px when who it's assigned to has a column. */}
        <Th aria-sort={table.ariaSort('due')} className={dueColumn(withAssignees)}>
          {t('due')}
        </Th>
        {/* Below tablet width who it's assigned to goes under the title too. Below 1280px this
            heading may wrap, like the last activity's, so the table fits. */}
        {withAssignees && (
          <Th className="hidden md:table-cell xl:whitespace-nowrap">{t('assignees')}</Th>
        )}
        {/* Below 1280px this heading and the last activity may wrap, so the table fits; from
            there on they stay on one line. */}
        <Th
          aria-sort={table.ariaSort('activity')}
          className="hidden md:table-cell xl:whitespace-nowrap"
        >
          {t('activity')}
        </Th>
        <Th>
          <span className="sr-only">{t('open')}</span>
        </Th>
      </tr>
    </thead>
  );
}

/**
 * A link to a project's Tasks table, by the project's name. It sits above
 * the link that covers its row (`relative z-10`), so it's a target of its
 * own, after the task's in the tab order.
 *
 * @param props - Component props.
 * @param props.project - The project.
 */
function ProjectLink({ project }: { project: MyTaskProject }) {
  return (
    <TextLink
      standalone
      href={projectTasksPath(project.key)}
      className="relative z-10 w-fit wrap-anywhere"
    >
      {project.name}
    </TextLink>
  );
}

/**
 * Makes the renderer of a subtask's parent's tag (`<parent>`) in "Subtask of
 * WEB-1": its number, as a link to its page above the link that covers the
 * row, like the project's. Defined outside the component, so React never
 * sees a new component type on a render.
 *
 * @param reference - The parent's number with its key.
 * @returns The renderer `t.rich` takes for the tag.
 */
function parentTag(reference: string) {
  return function ParentLink(chunks: ReactNode) {
    return (
      <TextLink href={taskPath(reference)} className="relative z-10 font-mono">
        {chunks}
      </TextLink>
    );
  };
}

/**
 * What a subtask says beside its number, in a table's row and on a board's
 * card: the task it's a subtask of, linked above the link that covers the
 * row or card.
 *
 * @param props - Component props.
 * @param props.parent - The parent's number with its key (e.g. `ABC-3`).
 */
export function TaskParentNote({ parent }: { parent: string }) {
  const t = useTranslations('tasks');
  return <span>{t.rich('list.subtaskOf', { reference: parent, parent: parentTag(parent) })}</span>;
}

/**
 * The avatars of who a task is assigned to, each with its name on hover.
 * They sit in a copy of the row's link, above the link that covers the row,
 * so hovering one shows its name and clicking one still opens the task; the
 * copy is left out of the keyboard's and screen readers' way, which get the
 * names as text next to it. A long row of them wraps, so the Assigned to
 * column never widens the table.
 *
 * @param props - Component props.
 * @param props.reference - The task's reference, which the copy links to.
 * @param props.people - Who it's assigned to.
 */
function AssigneeAvatars({
  reference,
  people,
}: {
  reference: string;
  people: readonly TaskPerson[];
}) {
  return (
    <Link
      href={taskPath(reference)}
      tabIndex={-1}
      aria-hidden="true"
      className="relative z-10 inline-flex w-fit"
    >
      <TaskPeopleAvatars people={people} wrap />
    </Link>
  );
}

/**
 * A task's row in a table of tasks: one link to its task, its title, with
 * its number under it (a subtask's with its parent beside it, a link of its
 * own) and, when a search found it in what's written, where.
 * From tablet width the status, the priority, who it's assigned to (in a
 * project's Tasks table) and the last activity have columns of their own,
 * and from 1280px the due date (from 1536px beside who it's assigned to);
 * below that they go under the title. A task
 * that's overdue says so. With its project (My tasks), the project's name
 * links to its Tasks table, on a line under the number, and from 1536px in
 * its own column with the key under it.
 *
 * @param props - Component props.
 * @param props.task - The task, with who it's assigned to in a project's Tasks table.
 * @param props.project - Its project, in a table across projects; left out in a project's own.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 */
export function TaskTableRow({
  task,
  project = undefined,
  today,
}: {
  task: TaskTableItem;
  project?: MyTaskProject;
  today: string;
}) {
  const t = useTranslations('tasks');
  const locale = useLocale();
  const nameOf = useTaskPersonName();
  const { assignees } = task;
  const withAssignees = assignees !== undefined;
  // Who it's assigned to, for screen readers, in a list the reader's language joins.
  const names = formatList(assignees?.map(nameOf) ?? [], locale);
  return (
    <Tr className="group relative">
      <Td>
        <div className="flex min-w-0 flex-col gap-1">
          {/* The link covers the whole row, so the row is one click target. */}
          <RowLink href={taskPath(task.reference)}>
            <span className="wrap-anywhere">{task.title}</span>
          </RowLink>
          {/* A subtask names its parent beside its number. */}
          <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span className="font-mono">{task.reference}</span>
            {task.parent && <TaskParentNote parent={task.parent} />}
          </span>
          {/* Its project on a line of its own, so a long name never leaves the number behind; from
              1536px the project has its own column. */}
          {project && (
            <span className="flex min-w-0 text-xs 2xl:hidden">
              <ProjectLink project={project} />
            </span>
          )}
          {/* Its milestone and its labels, when it has them. */}
          <TaskMilestoneNote milestone={task.milestone} />
          <TaskLabelBadges labels={task.labels} />
          {/* Where a search found it, when that's outside its title and number. */}
          {task.found && <TaskSearchFound found={task.found} />}
          {/* Below tablet width the status, the priority and who it's assigned to; below the
              due date's column, the due date, when it has one, which may wrap: beside a sidebar
              at 1024px a project's Tasks table, with its Assigned to column, fits only then. */}
          <span
            className={cn(
              'mt-1 flex flex-wrap items-center gap-2',
              !task.dueOn && 'md:hidden',
              task.dueOn && (withAssignees ? '2xl:hidden' : 'xl:hidden'),
            )}
          >
            <span className="contents md:hidden">
              <TaskStatusBadge status={task.status} wrap />
              <TaskPriorityBadge priority={task.priority} />
              {assignees && assignees.length > 0 && (
                <>
                  <AssigneeAvatars reference={task.reference} people={assignees} />
                  <span className="sr-only">{t('list.assignedToNames', { names })}</span>
                </>
              )}
            </span>
            {task.dueOn && (
              <TaskDueBadge due={task.dueOn} status={task.status} today={today} wrap />
            )}
          </span>
          <span className="text-xs text-muted-foreground md:hidden">
            <RelativeTime date={task.lastActivityAt} />
          </span>
        </div>
      </Td>
      {project && (
        <Td className="hidden 2xl:table-cell">
          <div className="flex min-w-0 flex-col gap-1">
            <ProjectLink project={project} />
            <span className="font-mono text-xs text-muted-foreground">{project.key}</span>
          </div>
        </Td>
      )}
      <Td className="hidden md:table-cell">
        <TaskStatusBadge status={task.status} wrap />
      </Td>
      <Td className="hidden md:table-cell">
        <TaskPriorityBadge priority={task.priority} short />
      </Td>
      <Td className={dueColumn(withAssignees)}>
        {task.dueOn ? (
          <TaskDueBadge due={task.dueOn} status={task.status} today={today} short />
        ) : (
          <span className="text-muted-foreground">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{t('due.none')}</span>
          </span>
        )}
      </Td>
      {assignees && (
        <Td className="hidden md:table-cell">
          {assignees.length > 0 ? (
            <>
              <AssigneeAvatars reference={task.reference} people={assignees} />
              <span className="sr-only">{names}</span>
            </>
          ) : (
            <span className="text-muted-foreground">
              <span aria-hidden="true">—</span>
              <span className="sr-only">{t('list.unassigned')}</span>
            </span>
          )}
        </Td>
      )}
      <Td className="hidden text-muted-foreground md:table-cell xl:whitespace-nowrap">
        <RelativeTime date={task.lastActivityAt} />
      </Td>
      <Td className="w-10 text-right">
        <ChevronRight
          aria-hidden="true"
          className="ml-auto size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        />
      </Td>
    </Tr>
  );
}
