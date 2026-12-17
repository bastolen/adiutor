/**
 * @file The head and the rows of a table of tasks (decision 0088), shared by
 * a project's Tasks table and My tasks, so a task looks the same in both:
 * its title as the link over the whole row, its number under it, where a
 * search found it, and its status, priority, due date and last activity in
 * columns of their own from the widths where they fit, under the title
 * below them. My tasks adds each task's project: under the number, and in
 * a column of its own from 1536px, where the table has its full width.
 * Their text comes from `tasks.list.columns`, and the labels' from `tasks`.
 */
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';

import RelativeTime from '@/components/ui/relative-time';
import RowLink from '@/components/ui/row-link';
import { Td, Th, Tr } from '@/components/ui/table';
import TextLink from '@/components/ui/text-link';
import cn from '@/lib/cn';
import type { TableLinks } from '@/lib/tables/page-url';
import type { TaskSort } from '@/lib/tables/tables';
import { projectTasksPath, taskPath } from '@/lib/tasks';
import type { MyTaskProject, TaskListItem } from '@/server/tasks';

import { TaskDueBadge, TaskPriorityBadge, TaskStatusBadge } from './task-badges';
import TaskSearchFound from './task-search-found';

/**
 * The head of a table of tasks. The column a table is sorted by has
 * `aria-sort`; the Sort menu sorts it.
 *
 * @param props - Component props.
 * @param props.table - The table's links, for which column it's sorted by.
 * @param props.withProject - Whether the rows name their project (My tasks).
 */
export function TaskTableHead({
  table,
  withProject = false,
}: {
  table: TableLinks<TaskSort>;
  withProject?: boolean;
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
            so the title keeps its room. */}
        <Th aria-sort={table.ariaSort('due')} className="hidden xl:table-cell">
          {t('due')}
        </Th>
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
 * A task's row in a table of tasks: one link to its task, its title, with
 * its number under it and, when a search found it in what's written, where.
 * From tablet width the status, the priority and the last activity have
 * columns of their own, and from 1280px the due date; below that they go
 * under the title. A task that's overdue says so. With its project (My
 * tasks), the project's name links to its Tasks table, on a line under the
 * number, and from 1536px in its own column with the key under it.
 *
 * @param props - Component props.
 * @param props.task - The task.
 * @param props.project - Its project, in a table across projects; left out in a project's own.
 * @param props.today - Today in the reader's time zone (`todayIn`), for what's overdue.
 */
export function TaskTableRow({
  task,
  project = undefined,
  today,
}: {
  task: TaskListItem;
  project?: MyTaskProject;
  today: string;
}) {
  const t = useTranslations('tasks');
  return (
    <Tr className="group relative">
      <Td>
        <div className="flex min-w-0 flex-col gap-1">
          {/* The link covers the whole row, so the row is one click target. */}
          <RowLink href={taskPath(task.reference)}>
            <span className="wrap-anywhere">{task.title}</span>
          </RowLink>
          <span className="font-mono text-xs text-muted-foreground">{task.reference}</span>
          {/* Its project on a line of its own, so a long name never leaves the number behind; from
              1536px the project has its own column. */}
          {project && (
            <span className="flex min-w-0 text-xs 2xl:hidden">
              <ProjectLink project={project} />
            </span>
          )}
          {/* Where a search found it, when that's outside its title and number. */}
          {task.found && <TaskSearchFound found={task.found} />}
          {/* Below tablet width the status and the priority; below 1280px the due date, when it
              has one. */}
          <span
            className={cn(
              'mt-1 flex flex-wrap items-center gap-2',
              task.dueOn ? 'xl:hidden' : 'md:hidden',
            )}
          >
            <span className="contents md:hidden">
              <TaskStatusBadge status={task.status} wrap />
              <TaskPriorityBadge priority={task.priority} />
            </span>
            {task.dueOn && <TaskDueBadge due={task.dueOn} status={task.status} today={today} />}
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
      <Td className="hidden xl:table-cell">
        {task.dueOn ? (
          <TaskDueBadge due={task.dueOn} status={task.status} today={today} short />
        ) : (
          <span className="text-muted-foreground">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{t('due.none')}</span>
          </span>
        )}
      </Td>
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
