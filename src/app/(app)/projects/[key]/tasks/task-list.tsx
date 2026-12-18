/**
 * @file A project's Tasks table (decision 0088), under the project's header
 * on `/projects/[key]/tasks`: the List | Board toggle, then its tasks with
 * what narrows them down (the status links, and the filters it shares with
 * the board: a search by text or number, and menus for the priority, the
 * due date, who a task is assigned to, its milestone and its labels), sorted and a page at a time. Its
 * text comes from `tasks.list`, and the labels' from `tasks`.
 */
import { ListTodo, Plus } from 'lucide-react';
import Link from 'next/link';
import { getTimeZone, getTranslations } from 'next-intl/server';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import { paginationFooter } from '@/components/ui/pagination';
import SegmentedNav from '@/components/ui/segmented-nav';
import { Table } from '@/components/ui/table';
import type { ProjectPermission } from '@/lib/authz/projects';
import { todayIn } from '@/lib/calendar';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import {
  DEFAULT_TASK_STATUS_FILTER,
  mayCreateTask,
  newTaskPath,
  projectTasksPath,
  TASK_STATUS_FILTERS,
  type TaskStatus,
  type TaskStatusFilter,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { listTasks } from '@/server/tasks';

import {
  isNarrowed,
  loadTaskFilters,
  TaskFilterBar,
  taskFilterParams,
} from '../../../_tasks/task-filters';
import { TaskTableHead, TaskTableRow } from '../../../_tasks/task-table';
import TaskViewToggle from '../../../_tasks/task-view-toggle';

/** Props for {@link TaskList}. */
interface TaskListProps {
  /** The project's key, which its links are built from. */
  projectKey: string;
  /** Whether the project is archived: then nobody creates tasks in it. */
  archived: boolean;
  /** What the reader may do in the project. */
  permissions: ReadonlySet<ProjectPermission>;
  /** The reader. */
  actor: Actor;
  /** The page's query parameters: the search, the filters, and the table's sort and page. */
  searchParams: SearchParams;
}

/** Why a table without tasks is empty: nothing matches, nothing is open, or there are none. */
type EmptyKind = 'noMatch' | 'open' | 'none';

/**
 * Works out why a table without tasks is empty. A search, a priority, a due
 * date or an assignee narrows the tasks down, and so do the Done and
 * Cancelled links and one status (a board's "See all"): nothing matches
 * them. Open is where the table starts, and All leaves no task out, so a
 * table that's empty under All without a search or a filter has no tasks
 * yet.
 *
 * @param status - The status link the table is on, or the one status it shows.
 * @param narrowed - Whether a search or one of the filter menus is in use.
 * @returns What the empty table is about.
 */
function emptyKindOf(status: TaskStatusFilter | TaskStatus, narrowed: boolean): EmptyKind {
  if (narrowed) {
    return 'noMatch';
  }
  if (status === 'open') {
    return 'open';
  }
  return status === 'all' ? 'none' : 'noMatch';
}

/**
 * The project's tasks, with the List | Board toggle above what narrows them
 * down: a row of status links (the open tasks first) with "New task" at its
 * end for whoever may create one now (they work on the project, it isn't
 * archived, and nobody is signed in as them), then the filters it shares
 * with the board (`TaskFilterBar`): the search with Sort beside it, and the
 * menus for the priority, the due date, who a task is assigned to and
 * the project's milestone and labels. `?status=` also takes one status, which a board's "See all" links to:
 * then no status link is current, and the caption names the status.
 *
 * Each row is one link to its task (`TaskTableRow`, shared with My tasks):
 * its title, with its number under it and, when a search found it in
 * what's written, where; its status, priority, due date, who it's assigned
 * to (a row of avatars, the names for screen readers) and last activity in
 * columns from the widths where they fit, under the title below them.
 *
 * An empty table says why it's empty ({@link emptyKindOf}) and, unless a
 * search or a filter emptied it, offers "New task" to whoever may create one.
 *
 * @returns The filters and the table (or an empty state).
 */
export default async function TaskList({
  projectKey,
  archived,
  permissions,
  actor,
  searchParams,
}: TaskListProps) {
  const [t, tTables, timeZone, filters] = await Promise.all([
    getTranslations('tasks.list'),
    getTranslations('tables'),
    getTimeZone(),
    loadTaskFilters(actor, projectKey, searchParams),
  ]);
  const { search, status, priority, due, assignee, milestone, labels, requested } = filters;
  const tasks = await listTasks(appContext, actor, projectKey, {
    search,
    status,
    priority,
    due,
    assignee,
    milestone,
    labels,
    timeZone,
    ...requested,
  });
  const pageParams = taskFilterParams(filters, true);
  const table = createPageUrl(projectTasksPath(projectKey), pageParams, tTables).table(
    PROJECT_TASKS_TABLE,
    { ...requested, page: tasks.page },
  );
  const today = todayIn(timeZone);
  const canCreate = mayCreateTask(permissions) && !archived && actor.signedInAs === null;
  const newButton = canCreate && (
    <Button asChild>
      <Link href={newTaskPath(projectKey)}>
        <Plus aria-hidden="true" className="size-4" />
        {t('new')}
      </Link>
    </Button>
  );
  const emptyKind = emptyKindOf(status, isNarrowed(filters));
  const mayCreate = { canCreate: canCreate ? 'yes' : 'no' };
  let emptyText = { title: t('empty.noMatchTitle'), description: t('empty.noMatchDescription') };
  if (emptyKind === 'open') {
    emptyText = {
      title: t('empty.openTitle'),
      description: t('empty.openDescription', mayCreate),
    };
  } else if (emptyKind === 'none') {
    emptyText = {
      title: t('empty.noneTitle'),
      description: t('empty.noneDescription', mayCreate),
    };
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <TaskViewToggle view="list" projectKey={projectKey} filters={filters} />
        {/* The status links, with "New task" at the end of their row. */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedNav
            label={t('statusLabel')}
            items={TASK_STATUS_FILTERS.map((value) => ({
              href: table.withParams({
                status: value === DEFAULT_TASK_STATUS_FILTER ? undefined : value,
              }),
              label: t('statusOption', { status: value }),
              current: value === status,
            }))}
          />
          {newButton}
        </div>
        <TaskFilterBar
          filters={filters}
          table={table}
          params={pageParams}
          sortable={tasks.total > 0}
        />
      </div>

      <Card flush footer={paginationFooter(table, tasks, t('rows'))}>
        {tasks.total === 0 ? (
          <EmptyState
            icon={ListTodo}
            title={emptyText.title}
            description={emptyText.description}
            action={emptyKind === 'noMatch' ? undefined : newButton || undefined}
          />
        ) : (
          <Table
            caption={table.caption(
              t('caption', { status, matching: search ? 'yes' : 'no', search }),
              tasks,
            )}
          >
            <TaskTableHead table={table} withAssignees />
            <tbody>
              {tasks.items.map((task) => (
                <TaskTableRow key={task.reference} task={task} today={today} />
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
