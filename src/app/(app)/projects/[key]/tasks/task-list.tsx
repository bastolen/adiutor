/**
 * @file A project's Tasks table (decision 0088), under the project's header
 * on `/projects/[key]/tasks`: its tasks with what narrows them down (the
 * status links, a search by text or number, and menus for the priority, the
 * due date and who a task is assigned to), sorted and a page at a time. Its text comes from
 * `tasks.list`, and the labels' from `tasks`.
 */
import { ListTodo, Plus } from 'lucide-react';
import Link from 'next/link';
import { getTimeZone, getTranslations } from 'next-intl/server';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import FilterMenu, { type FilterOption } from '@/components/ui/filter-menu';
import { paginationFooter } from '@/components/ui/pagination';
import SearchForm from '@/components/ui/search-form';
import SegmentedNav from '@/components/ui/segmented-nav';
import SortMenu from '@/components/ui/sort-menu';
import { Table } from '@/components/ui/table';
import type { ProjectPermission } from '@/lib/authz/projects';
import { todayIn } from '@/lib/calendar';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import {
  DEFAULT_TASK_STATUS_FILTER,
  isTaskDueFilter,
  isTaskPriority,
  isTaskStatus,
  isTaskStatusFilter,
  mayCreateTask,
  newTaskPath,
  projectTasksPath,
  TASK_DUE_FILTERS,
  TASK_PRIORITIES,
  TASK_STATUS_FILTERS,
  type TaskStatus,
  type TaskStatusFilter,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { listTaskAssigneeChoices, listTasks } from '@/server/tasks';

import { TaskTableHead, TaskTableRow } from '../../../_tasks/task-table';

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
 * The project's tasks, with what narrows them down: a row of status links
 * (the open tasks first) with "New task" at its end for whoever may create
 * one now (they work on the project, it isn't archived, and nobody is
 * signed in as them), the search with Sort beside it, and a row of menus
 * for the priority, the due date ("today" is the reader's, in their time
 * zone) and who a task is assigned to (Anyone, Me for whoever works on the
 * project, Not assigned, then the people its tasks are assigned to, each
 * by their key in the project, never a user ID). `?status=` also takes one
 * status, which a board's "See all" links to: then no status link is
 * current, and the caption names the status.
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
  const [t, tTables, timeZone] = await Promise.all([
    getTranslations('tasks.list'),
    getTranslations('tables'),
    getTimeZone(),
  ]);
  // A statement of its own: `pnpm lint:messages` reads only the first translator of a list.
  const tTasks = await getTranslations('tasks');
  const search = searchParam(searchParams.q)?.trim() ?? '';
  const statusParam = searchParam(searchParams.status);
  const status =
    isTaskStatusFilter(statusParam) || isTaskStatus(statusParam)
      ? statusParam
      : DEFAULT_TASK_STATUS_FILTER;
  const priorityParam = searchParam(searchParams.priority);
  const priority = isTaskPriority(priorityParam) ? priorityParam : undefined;
  const dueParam = searchParam(searchParams.due);
  const due = isTaskDueFilter(dueParam) ? dueParam : undefined;
  const choices = await listTaskAssigneeChoices(appContext, actor, projectKey);
  const assigneeParam = searchParam(searchParams.assignee);
  // An assignee to filter by only counts when it's one the menu offers.
  const assignee =
    assigneeParam === 'none' ||
    (assigneeParam === 'me' && choices.mayBeAssigned) ||
    choices.people.some(({ key }) => key === assigneeParam)
      ? assigneeParam
      : undefined;
  const requested = parseTableState(PROJECT_TASKS_TABLE, searchParams);
  const tasks = await listTasks(appContext, actor, projectKey, {
    search,
    status,
    priority,
    due,
    assignee,
    timeZone,
    ...requested,
  });
  // The filters before the search, the order the search form submits them in; the default status
  // stays out of the links.
  const pageParams: Record<string, string | undefined> = {
    status: status === DEFAULT_TASK_STATUS_FILTER ? undefined : status,
    priority,
    due,
    assignee,
    q: search,
  };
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
  /**
   * The options of a filter menu: "all" first (no value for the parameter),
   * then one per value, each linking to the table with that value, and the
   * chosen one marked as the current one.
   *
   * @param param - The query parameter the menu filters by.
   * @param allLabel - The text of the option that removes the filter.
   * @param chosen - The value the table is filtered by now, if any.
   * @param items - The values to choose from, with their labels.
   * @returns The options.
   */
  const filterOptions = (
    param: 'priority' | 'due' | 'assignee',
    allLabel: string,
    chosen: string | undefined,
    items: { value: string; label: string }[],
  ): FilterOption[] => [
    {
      value: '',
      label: allLabel,
      href: table.withParams({ [param]: undefined }),
      current: !chosen,
    },
    ...items.map(({ value, label }) => ({
      value,
      label,
      href: table.withParams({ [param]: value }),
      current: value === chosen,
    })),
  ];
  // The filters the search form keeps; the search is its own field.
  const kept = Object.entries(pageParams).filter(
    (entry): entry is [string, string] => entry[0] !== 'q' && entry[1] !== undefined,
  );
  const emptyKind = emptyKindOf(
    status,
    search !== '' || priority !== undefined || due !== undefined || assignee !== undefined,
  );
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
        {/* The search, with Sort beside it, on a row that wraps only on phones (where Sort just
            says Sort): the search gives up room first, so a longer sort only narrows it. */}
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
          <SearchForm
            id="task-search"
            label={t('searchLabel')}
            placeholder={t('searchPlaceholder')}
            defaultValue={search}
            hiddenFields={{ ...Object.fromEntries(kept), ...table.hiddenFields() }}
          />
          {tasks.total > 0 && (
            <div className="shrink-0 sm:ml-auto">
              <SortMenu label={t('rows')} options={table.sortOptions()} />
            </div>
          )}
        </div>
        {/* The filters on a row of their own, so a choice never moves the search or Sort. */}
        <div className="flex flex-wrap items-center gap-2">
          <FilterMenu
            label={t('priorityFilter')}
            menuLabel={t('priorityMenu')}
            options={filterOptions(
              'priority',
              t('allPriorities'),
              priority,
              TASK_PRIORITIES.map((value) => ({
                value,
                label: tTasks('priority.label', { priority: value }),
              })),
            )}
          />
          <FilterMenu
            label={t('dueFilter')}
            menuLabel={t('dueMenu')}
            options={filterOptions(
              'due',
              t('anyDue'),
              due,
              TASK_DUE_FILTERS.map((value) => ({
                value,
                label: t('dueOption', { due: value }),
              })),
            )}
          />
          <FilterMenu
            label={t('assigneeFilter')}
            menuLabel={t('assigneeMenu')}
            options={filterOptions('assignee', t('anyAssignee'), assignee, [
              ...(choices.mayBeAssigned ? [{ value: 'me', label: t('assignedToMe') }] : []),
              { value: 'none', label: t('unassigned') },
              // The reader is "Me" already, and never among the names.
              ...choices.people.map(({ key, name }) => ({ value: key, label: name })),
            ])}
          />
        </div>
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
