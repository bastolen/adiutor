/**
 * @file A project's Tasks table (decision 0088), under the project's header
 * on `/projects/[key]/tasks`: its tasks with what narrows them down (the
 * status links, a search by text or number, and menus for the priority and
 * the due date), sorted and a page at a time. Its text comes from
 * `tasks.list`, and the labels' from `tasks`.
 */
import { ChevronRight, ListTodo, Plus } from 'lucide-react';
import Link from 'next/link';
import { getTimeZone, getTranslations } from 'next-intl/server';

import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import EmptyState from '@/components/ui/empty-state';
import FilterMenu, { type FilterOption } from '@/components/ui/filter-menu';
import { paginationFooter } from '@/components/ui/pagination';
import RelativeTime from '@/components/ui/relative-time';
import RowLink from '@/components/ui/row-link';
import SearchForm from '@/components/ui/search-form';
import SegmentedNav from '@/components/ui/segmented-nav';
import SortMenu from '@/components/ui/sort-menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import type { ProjectPermission } from '@/lib/authz/projects';
import { todayIn } from '@/lib/calendar';
import cn from '@/lib/cn';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import {
  DEFAULT_TASK_STATUS_FILTER,
  isTaskDueFilter,
  isTaskPriority,
  isTaskStatusFilter,
  mayCreateTask,
  newTaskPath,
  projectTasksPath,
  TASK_DUE_FILTERS,
  TASK_PRIORITIES,
  TASK_STATUS_FILTERS,
  taskPath,
  type TaskStatusFilter,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { listTasks } from '@/server/tasks';

import { TaskDueBadge, TaskPriorityBadge, TaskStatusBadge } from '../../../_tasks/task-badges';
import TaskSearchFound from '../../../_tasks/task-search-found';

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
 * Works out why a table without tasks is empty. A search, a priority or a
 * due date narrows the tasks down, and so do the Done and Cancelled links:
 * nothing matches them. Open is where the table starts, and All leaves no
 * task out, so a table that's empty under All without a search or a filter
 * has no tasks yet.
 *
 * @param status - The status link the table is on.
 * @param narrowed - Whether a search or one of the filter menus is in use.
 * @returns What the empty table is about.
 */
function emptyKindOf(status: TaskStatusFilter, narrowed: boolean): EmptyKind {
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
 * for the priority and the due date ("today" is the reader's, in their
 * time zone).
 *
 * Each row is one link to its task: its title, with its number under it
 * and, when a search found it in what's written, where. From tablet width
 * the status, the priority and the last activity have columns of their
 * own, and from 1280px the due date, where the table has the room for it;
 * below that they go under the title. A task that's overdue says so.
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
  const status = isTaskStatusFilter(statusParam) ? statusParam : DEFAULT_TASK_STATUS_FILTER;
  const priorityParam = searchParam(searchParams.priority);
  const priority = isTaskPriority(priorityParam) ? priorityParam : undefined;
  const dueParam = searchParam(searchParams.due);
  const due = isTaskDueFilter(dueParam) ? dueParam : undefined;
  const requested = parseTableState(PROJECT_TASKS_TABLE, searchParams);
  const tasks = await listTasks(appContext, actor, projectKey, {
    search,
    status,
    priority,
    due,
    timeZone,
    ...requested,
  });
  // The filters before the search, the order the search form submits them in; the default status
  // stays out of the links.
  const pageParams: Record<string, string | undefined> = {
    status: status === DEFAULT_TASK_STATUS_FILTER ? undefined : status,
    priority,
    due,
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
    param: 'priority' | 'due',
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
    search !== '' || priority !== undefined || due !== undefined,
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
            <thead>
              <tr>
                {/* Sorting by when tasks were created is sorting by their numbers. */}
                <Th aria-sort={table.ariaSort('created')}>{t('columns.task')}</Th>
                {/* Below tablet width the status, priority and activity go under the title. */}
                <Th className="hidden md:table-cell">{t('columns.status')}</Th>
                <Th aria-sort={table.ariaSort('priority')} className="hidden md:table-cell">
                  {t('columns.priority')}
                </Th>
                {/* Below 1280px, where the content is narrowest, the due date goes under the
                    title too, so the title keeps its room. */}
                <Th aria-sort={table.ariaSort('due')} className="hidden xl:table-cell">
                  {t('columns.due')}
                </Th>
                {/* Below 1280px this heading and the last activity may wrap, so the table fits;
                    from there on they stay on one line. */}
                <Th
                  aria-sort={table.ariaSort('activity')}
                  className="hidden md:table-cell xl:whitespace-nowrap"
                >
                  {t('columns.activity')}
                </Th>
                <Th>
                  <span className="sr-only">{t('columns.open')}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {tasks.items.map((task) => (
                <Tr key={task.reference} className="group relative">
                  <Td>
                    <div className="flex min-w-0 flex-col gap-1">
                      {/* The link covers the whole row, so the row is one click target. */}
                      <RowLink href={taskPath(task.reference)}>
                        <span className="wrap-anywhere">{task.title}</span>
                      </RowLink>
                      <span className="font-mono text-xs text-muted-foreground">
                        {task.reference}
                      </span>
                      {/* Where a search found it, when that's outside its title and number. */}
                      {task.found && <TaskSearchFound found={task.found} />}
                      {/* Below tablet width the status and the priority; below 1280px the due
                          date, when it has one. */}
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
                        {task.dueOn && (
                          <TaskDueBadge due={task.dueOn} status={task.status} today={today} />
                        )}
                      </span>
                      <span className="text-xs text-muted-foreground md:hidden">
                        <RelativeTime date={task.lastActivityAt} />
                      </span>
                    </div>
                  </Td>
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
                        <span className="sr-only">{tTasks('due.none')}</span>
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
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
