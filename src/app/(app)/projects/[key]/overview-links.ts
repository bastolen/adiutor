/**
 * @file The links the cards of a project's Overview make into its Tasks
 * list (decision 0094): one helper, so every number leads to the list as
 * the board's "See all" does, with the table's own default sort and the
 * filters a card asks for.
 */
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import { projectTasksPath } from '@/lib/tasks';

/** Translates the `tables` namespace, which the table's links are built with. */
type TablesTranslator = Parameters<typeof createPageUrl>[2];

/**
 * Builds a link to the project's Tasks list from the filters it takes
 * (`status`, `due`, `assignee`, `milestone`); an `undefined` filter is left out.
 */
export type TasksLink = (filters: Record<string, string | undefined>) => string;

/**
 * Makes the function that links to a project's Tasks list with filters.
 * The list starts on its first page, in its default sort, and its default
 * status (open tasks) when no `status` is given.
 *
 * @param projectKey - The project's key.
 * @param tTables - Translates the `tables` namespace (`getTranslations('tables')`).
 * @returns The link builder.
 */
export default function tasksLinkFor(projectKey: string, tTables: TablesTranslator): TasksLink {
  const table = createPageUrl(projectTasksPath(projectKey), {}, tTables).table(
    PROJECT_TASKS_TABLE,
    parseTableState(PROJECT_TASKS_TABLE, {}),
  );
  return (filters) => table.withParams(filters);
}
