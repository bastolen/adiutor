/**
 * @file The List | Board toggle of a project's tasks: two links, to its
 * Tasks table and its board (`/projects/ABC/tasks` and
 * `/projects/ABC/board`), that keep what the tasks are narrowed down by.
 * Its text comes from `tasks.board`.
 */
import { useTranslations } from 'next-intl';

import SegmentedNav from '@/components/ui/segmented-nav';
import { createPageUrl } from '@/lib/tables/page-url';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import { projectBoardPath, projectTasksPath } from '@/lib/tasks';

import { type TaskFilterState, taskFilterParams } from './task-filters';

/** The two ways to view a project's tasks. */
export type TaskView = 'list' | 'board';

/**
 * Links to the Tasks table and the board, shown as one segmented control,
 * the current view marked. Each keeps the search, the filter menus and the
 * sort (the board's open lanes keep the table's sort), and the number of
 * rows or cards (`size`); it drops the status and the page, which mean
 * nothing on the board, whose lanes are the statuses. The links are built
 * from the known parameters only, never by copying the address.
 *
 * @param props - Component props.
 * @param props.view - The view the page shows.
 * @param props.projectKey - The project's key.
 * @param props.filters - The page's filters.
 */
export default function TaskViewToggle({
  view,
  projectKey,
  filters,
}: {
  view: TaskView;
  projectKey: string;
  filters: TaskFilterState;
}) {
  const t = useTranslations('tasks.board');
  const tTables = useTranslations('tables');
  const params = taskFilterParams(filters, false);
  const state = { ...filters.requested, page: 1 };
  const paths: Record<TaskView, string> = {
    list: projectTasksPath(projectKey),
    board: projectBoardPath(projectKey),
  };
  /**
   * The address of a view, with the filters kept.
   *
   * @param to - The view.
   * @returns The address.
   */
  const hrefOf = (to: TaskView) => {
    const page = createPageUrl(paths[to], params, tTables);
    page.table(PROJECT_TASKS_TABLE, state);
    return page.current();
  };
  return (
    <SegmentedNav
      label={t('viewLabel')}
      items={(['list', 'board'] as const).map((option) => ({
        href: hrefOf(option),
        label: t('view', { view: option }),
        current: option === view,
      }))}
    />
  );
}
