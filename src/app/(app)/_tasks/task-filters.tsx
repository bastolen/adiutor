/**
 * @file What narrows a project's tasks down, shared by its two views, the
 * Tasks table and the board, so both read the address alike and show the
 * same controls: the search with Sort beside it, and a row of menus for the
 * priority, the due date, who a task is assigned to and, for a project that
 * has them, its milestone and its labels (several at once, a task must have
 * every one). The table adds its status links above them; the board, whose
 * lanes are the statuses, adds "Cards per lane" at the end of the menus' row.
 * Its text comes from `tasks.list`, and the labels' from `tasks`.
 */
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import FilterMenu, { FilterChecksMenu, type FilterOption } from '@/components/ui/filter-menu';
import SearchForm from '@/components/ui/search-form';
import SortMenu from '@/components/ui/sort-menu';
import { MAX_LABEL_FILTER } from '@/lib/input-rules';
import { labelFilterParam, parseLabelFilter } from '@/lib/projects';
import { type SearchParams, searchParam } from '@/lib/search-params';
import type { TableLinks } from '@/lib/tables/page-url';
import { parseTableState, type TableState } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE, type TaskSort } from '@/lib/tables/tables';
import {
  DEFAULT_TASK_STATUS_FILTER,
  isTaskDueFilter,
  isTaskPriority,
  isTaskStatus,
  isTaskStatusFilter,
  NO_MILESTONE_FILTER,
  TASK_DUE_FILTERS,
  TASK_PRIORITIES,
  type TaskDueFilter,
  type TaskPriority,
  type TaskStatus,
  type TaskStatusFilter,
} from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import {
  type LabelView,
  listProjectLabels,
  listProjectMilestones,
  type MilestoneView,
} from '@/server/projects';
import { listTaskAssigneeChoices, type TaskAssigneeChoices } from '@/server/tasks';

/** What a view of a project's tasks is narrowed down by, as its address says it. */
export interface TaskFilterState {
  /** The search, trimmed; empty for none. */
  search: string;
  /** The status link, or one status (a board's "See all"); the Tasks table's only. */
  status: TaskStatusFilter | TaskStatus;
  /** The priority, or nothing for every priority. */
  priority: TaskPriority | undefined;
  /** The due-date filter, or nothing for every task. */
  due: TaskDueFilter | undefined;
  /** `me`, `none` or someone's key, as far as the Assignee menu offers it; nothing for anyone. */
  assignee: string | undefined;
  /** `none` or the ID of one of the project's milestones, as far as the Milestone menu offers it; nothing for all. */
  milestone: string | undefined;
  /** The keys of the labels a task must all have, sorted, only of labels the project has; empty for none. */
  labels: string[];
  /** The sort, the direction, the page and the size the address asks for. */
  requested: TableState<TaskSort>;
  /** What the Assignee menu offers the reader. */
  choices: TaskAssigneeChoices;
  /** The project's milestones, open ones first, for the Milestone menu. */
  milestones: readonly MilestoneView[];
  /** The project's labels, archived ones last, for the Labels menu. */
  labelChoices: readonly LabelView[];
}

/**
 * Reads what the address narrows a project's tasks down by, and what the
 * menus offer: anything that isn't one of a filter's values is the default,
 * an assignee counts only when the menu offers it, and so does a milestone
 * (`none` or one of the project's) and a label (at most `MAX_LABEL_FILTER`).
 *
 * @param actor - The reader.
 * @param projectKey - The project's key.
 * @param searchParams - The page's query parameters.
 * @returns The filters.
 */
export async function loadTaskFilters(
  actor: Actor,
  projectKey: string,
  searchParams: SearchParams,
): Promise<TaskFilterState> {
  const [choices, milestones, labelChoices] = await Promise.all([
    listTaskAssigneeChoices(appContext, actor, projectKey),
    listProjectMilestones(appContext, actor, projectKey),
    listProjectLabels(appContext, actor, projectKey),
  ]);
  const statusParam = searchParam(searchParams.status);
  const priorityParam = searchParam(searchParams.priority);
  const dueParam = searchParam(searchParams.due);
  const assigneeParam = searchParam(searchParams.assignee);
  const milestoneParam = searchParam(searchParams.milestone);
  return {
    search: searchParam(searchParams.q)?.trim() ?? '',
    status:
      isTaskStatusFilter(statusParam) || isTaskStatus(statusParam)
        ? statusParam
        : DEFAULT_TASK_STATUS_FILTER,
    priority: isTaskPriority(priorityParam) ? priorityParam : undefined,
    due: isTaskDueFilter(dueParam) ? dueParam : undefined,
    assignee:
      assigneeParam === 'none' ||
      (assigneeParam === 'me' && choices.mayBeAssigned) ||
      choices.people.some(({ key }) => key === assigneeParam)
        ? assigneeParam
        : undefined,
    milestone:
      milestoneParam === NO_MILESTONE_FILTER || milestones.some(({ id }) => id === milestoneParam)
        ? milestoneParam
        : undefined,
    labels: parseLabelFilter(searchParam(searchParams.labels), (key) =>
      labelChoices.some((each) => each.key === key),
    ),
    requested: parseTableState(PROJECT_TASKS_TABLE, searchParams),
    choices,
    milestones,
    labelChoices,
  };
}

/**
 * The query parameters a view's links keep, the filters before the search,
 * the order the search form submits them in. The default status stays out,
 * and so does every status on the board, whose lanes are the statuses.
 *
 * @param filters - The view's filters.
 * @param withStatus - Whether the view keeps the status (the Tasks table).
 * @returns The parameters.
 */
export function taskFilterParams(
  filters: TaskFilterState,
  withStatus: boolean,
): Record<string, string | undefined> {
  return {
    status:
      withStatus && filters.status !== DEFAULT_TASK_STATUS_FILTER ? filters.status : undefined,
    priority: filters.priority,
    due: filters.due,
    assignee: filters.assignee,
    milestone: filters.milestone,
    labels: labelFilterParam(filters.labels),
    q: filters.search,
  };
}

/**
 * Whether a search or one of the filter menus narrows the tasks down.
 *
 * @param filters - The view's filters.
 * @returns Whether one does.
 */
export function isNarrowed(filters: TaskFilterState): boolean {
  return (
    filters.search !== '' ||
    filters.priority !== undefined ||
    filters.due !== undefined ||
    filters.assignee !== undefined ||
    filters.milestone !== undefined ||
    filters.labels.length > 0
  );
}

/**
 * Props for {@link TaskFilterBar}.
 */
interface TaskFilterBarProps {
  /** The view's filters. */
  filters: TaskFilterState;
  /** The view's links, which the menus and Sort change. */
  table: TableLinks<TaskSort>;
  /** The parameters the view's links keep ({@link taskFilterParams}). */
  params: Record<string, string | undefined>;
  /** Whether to offer Sort: not on a Tasks table without tasks. */
  sortable: boolean;
  /** What else the menus' row holds at its end: the board's "Cards per lane". */
  children?: ReactNode;
}

/**
 * The search, with Sort beside it, on a row that wraps only on phones
 * (where Sort just says Sort): the search gives up room first, so a longer
 * sort only narrows it. Then the filter menus on a row of their own, so a
 * choice never moves the search or Sort: the priority, the due date ("today"
 * is the reader's, in their time zone) and who a task is assigned to
 * (Anyone, Me for whoever works on the project, Not assigned, then the
 * people its tasks are assigned to, each by their key in the project, never
 * a user ID), then the project's milestone (All, No milestone, each of its
 * milestones, closed ones marked) and its labels (tick up to five), each
 * only once the project has some. The search form keeps every other filter and the sort.
 *
 * @returns The two rows.
 */
export function TaskFilterBar({
  filters,
  table,
  params,
  sortable,
  children = undefined,
}: TaskFilterBarProps) {
  const t = useTranslations('tasks.list');
  const tTasks = useTranslations('tasks');
  /**
   * The options of a filter menu: "all" first (no value for the parameter),
   * then one per value, each linking to the view with that value, and the
   * chosen one marked as the current one.
   *
   * @param param - The query parameter the menu filters by.
   * @param allLabel - The text of the option that removes the filter.
   * @param chosen - The value the view is filtered by now, if any.
   * @param items - The values to choose from, with their labels.
   * @returns The options.
   */
  const filterOptions = (
    param: 'priority' | 'due' | 'assignee' | 'milestone',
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
  // As many labels chosen as a list is filtered by at once.
  const full = filters.labels.length >= MAX_LABEL_FILTER;
  // The filters the search form keeps; the search is its own field.
  const kept = Object.entries(params).filter(
    (entry): entry is [string, string] => entry[0] !== 'q' && entry[1] !== undefined,
  );
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 sm:flex-nowrap">
        <SearchForm
          id="task-search"
          label={t('searchLabel')}
          placeholder={t('searchPlaceholder')}
          defaultValue={filters.search}
          hiddenFields={{ ...Object.fromEntries(kept), ...table.hiddenFields() }}
        />
        {sortable && (
          <div className="shrink-0 sm:ml-auto">
            <SortMenu label={t('rows')} options={table.sortOptions()} />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <FilterMenu
          label={t('priorityFilter')}
          menuLabel={t('priorityMenu')}
          options={filterOptions(
            'priority',
            t('allPriorities'),
            filters.priority,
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
            filters.due,
            TASK_DUE_FILTERS.map((value) => ({ value, label: t('dueOption', { due: value }) })),
          )}
        />
        <FilterMenu
          label={t('assigneeFilter')}
          menuLabel={t('assigneeMenu')}
          options={filterOptions('assignee', t('anyAssignee'), filters.assignee, [
            ...(filters.choices.mayBeAssigned ? [{ value: 'me', label: t('assignedToMe') }] : []),
            { value: 'none', label: t('unassigned') },
            // The reader is "Me" already, and never among the names.
            ...filters.choices.people.map(({ key, name }) => ({ value: key, label: name })),
          ])}
        />
        {(filters.milestones.length > 0 || filters.milestone !== undefined) && (
          <FilterMenu
            label={t('milestoneFilter')}
            menuLabel={t('milestoneMenu')}
            options={filterOptions('milestone', t('anyMilestone'), filters.milestone, [
              { value: NO_MILESTONE_FILTER, label: t('noMilestone') },
              ...filters.milestones.map(({ id, name, closedAt }) => ({
                value: id,
                label: closedAt ? t('closedMilestone', { name }) : name,
              })),
            ])}
          />
        )}
        {filters.labelChoices.length > 0 && (
          <FilterChecksMenu
            label={t('labelsFilter')}
            menuLabel={t('labelsMenu')}
            clearLabel={t('clearLabels')}
            clearHref={table.withParams({ labels: undefined })}
            // With as many chosen as a list takes, the others wait until one is taken away.
            limitNote={full ? t('labelsLimit', { maximum: MAX_LABEL_FILTER }) : undefined}
            options={filters.labelChoices.map(({ key, name, archived }) => {
              const chosen = filters.labels.includes(key);
              return {
                value: key,
                label: archived ? t('archivedLabel', { name }) : name,
                checked: chosen,
                disabled: full && !chosen,
                // Each choice adds its label to those chosen, or takes it away.
                href: table.withParams({
                  labels: labelFilterParam(
                    chosen
                      ? filters.labels.filter((each) => each !== key)
                      : [...filters.labels, key],
                  ),
                }),
              };
            })}
          />
        )}
        {children}
      </div>
    </>
  );
}
