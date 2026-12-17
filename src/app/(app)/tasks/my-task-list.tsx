/**
 * @file My tasks' table (decision 0088), on `/tasks`: the tasks assigned to
 * the reader across their projects, with what narrows them down (the status
 * links, a search by text or number, and menus for the project and the due
 * date), sorted and a page at a time. Its rows are a project's Tasks
 * table's (`TaskTableRow`), with each task's project. Its text comes from
 * `tasks.mine` and, for what it shares with a project's Tasks table,
 * `tasks.list`.
 */
import { ListTodo } from 'lucide-react';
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
import { todayIn } from '@/lib/calendar';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { MY_TASKS_TABLE } from '@/lib/tables/tables';
import {
  DEFAULT_TASK_STATUS_FILTER,
  isTaskDueFilter,
  isTaskStatusFilter,
  MY_TASKS_PATH,
  TASK_DUE_FILTERS,
  TASK_STATUS_FILTERS,
  type TaskStatusFilter,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { listMyTaskProjects, listMyTasks } from '@/server/tasks';

import { TaskTableHead, TaskTableRow } from '../_tasks/task-table';

/** Props for {@link MyTaskList}. */
interface MyTaskListProps {
  /** The reader. */
  actor: Actor;
  /** The page's query parameters: the search, the filters, and the table's sort and page. */
  searchParams: SearchParams;
}

/** Why a table without tasks is empty: nothing matches, nothing is open, or there are none. */
type EmptyKind = 'noMatch' | 'open' | 'none';

/**
 * Works out why a table without tasks is empty, as a project's Tasks table
 * does: a search, a project or a due date narrows the tasks down, and so do
 * the Done and Cancelled links; Open is where the table starts, and All
 * leaves no task out, so a table that's empty under All without a search or
 * a filter has no tasks assigned to the reader at all.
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
 * The tasks assigned to the reader, with what narrows them down: a row of
 * status links (the open tasks first), the search with Sort beside it, and
 * a row of menus for the project (the projects in which tasks are assigned
 * to them) and the due date ("today" is the reader's, in their time zone).
 * A project in the address that isn't one of those is left out, so the
 * menu and the table agree.
 *
 * Each row is one link to its task, with its project's name linking to the
 * project's Tasks table (`TaskTableRow`). An empty table says why it's
 * empty ({@link emptyKindOf}) and, unless a search or a filter emptied it,
 * offers the way to the reader's projects.
 *
 * @returns The filters and the table (or an empty state).
 */
export default async function MyTaskList({ actor, searchParams }: MyTaskListProps) {
  const [t, tTables, timeZone] = await Promise.all([
    getTranslations('tasks.mine'),
    getTranslations('tables'),
    getTimeZone(),
  ]);
  // Statements of their own: `pnpm lint:messages` reads only the first translator of a list.
  const tList = await getTranslations('tasks.list');
  const search = searchParam(searchParams.q)?.trim() ?? '';
  const statusParam = searchParam(searchParams.status);
  const status = isTaskStatusFilter(statusParam) ? statusParam : DEFAULT_TASK_STATUS_FILTER;
  const dueParam = searchParam(searchParams.due);
  const due = isTaskDueFilter(dueParam) ? dueParam : undefined;
  const requested = parseTableState(MY_TASKS_TABLE, searchParams);
  const projects = await listMyTaskProjects(appContext, actor);
  const projectParam = searchParam(searchParams.project);
  const project = projects.find(({ key }) => key === projectParam)?.key;
  const tasks = await listMyTasks(appContext, actor, {
    search,
    status,
    due,
    project,
    timeZone,
    ...requested,
  });
  // The filters before the search, the order the search form submits them in; the default status
  // stays out of the links.
  const pageParams: Record<string, string | undefined> = {
    status: status === DEFAULT_TASK_STATUS_FILTER ? undefined : status,
    project,
    due,
    q: search,
  };
  const table = createPageUrl(MY_TASKS_PATH, pageParams, tTables).table(MY_TASKS_TABLE, {
    ...requested,
    page: tasks.page,
  });
  const today = todayIn(timeZone);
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
    param: 'project' | 'due',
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
    search !== '' || project !== undefined || due !== undefined,
  );
  let emptyText = {
    title: tList('empty.noMatchTitle'),
    description: tList('empty.noMatchDescription'),
  };
  if (emptyKind === 'open') {
    emptyText = { title: t('empty.openTitle'), description: t('empty.openDescription') };
  } else if (emptyKind === 'none') {
    emptyText = { title: t('empty.noneTitle'), description: t('empty.noneDescription') };
  }

  return (
    <>
      <div className="flex flex-col gap-4">
        <SegmentedNav
          label={tList('statusLabel')}
          items={TASK_STATUS_FILTERS.map((value) => ({
            href: table.withParams({
              status: value === DEFAULT_TASK_STATUS_FILTER ? undefined : value,
            }),
            label: tList('statusOption', { status: value }),
            current: value === status,
          }))}
        />
        {/* The search, with Sort beside it, on a row that wraps only on phones (where Sort just
            says Sort): the search gives up room first, so a longer sort only narrows it. */}
        <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
          <SearchForm
            id="my-task-search"
            label={t('searchLabel')}
            placeholder={tList('searchPlaceholder')}
            defaultValue={search}
            hiddenFields={{ ...Object.fromEntries(kept), ...table.hiddenFields() }}
          />
          {tasks.total > 0 && (
            <div className="shrink-0 sm:ml-auto">
              <SortMenu label={tList('rows')} options={table.sortOptions()} />
            </div>
          )}
        </div>
        {/* The filters on a row of their own, so a choice never moves the search or Sort. */}
        <div className="flex flex-wrap items-center gap-2">
          <FilterMenu
            label={t('projectFilter')}
            menuLabel={t('projectMenu')}
            options={filterOptions(
              'project',
              t('allProjects'),
              project,
              projects.map(({ key, name }) => ({ value: key, label: name })),
            )}
          />
          <FilterMenu
            label={tList('dueFilter')}
            menuLabel={tList('dueMenu')}
            options={filterOptions(
              'due',
              tList('anyDue'),
              due,
              TASK_DUE_FILTERS.map((value) => ({
                value,
                label: tList('dueOption', { due: value }),
              })),
            )}
          />
        </div>
      </div>

      <Card flush footer={paginationFooter(table, tasks, tList('rows'))}>
        {tasks.total === 0 ? (
          <EmptyState
            icon={ListTodo}
            title={emptyText.title}
            description={emptyText.description}
            action={
              emptyKind === 'noMatch' ? undefined : (
                <Button variant="secondary" asChild>
                  <Link href="/projects">{t('empty.projects')}</Link>
                </Button>
              )
            }
          />
        ) : (
          <Table
            caption={table.caption(
              t('caption', { status, matching: search ? 'yes' : 'no', search }),
              tasks,
            )}
          >
            <TaskTableHead table={table} withProject />
            <tbody>
              {tasks.items.map((task) => (
                <TaskTableRow
                  key={task.reference}
                  task={task}
                  project={task.project}
                  today={today}
                />
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
