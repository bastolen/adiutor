/**
 * @file A project's Tasks, served at `/projects/[key]/tasks` (decision
 * 0088): its Tasks table (`task-list.tsx`) under the project's header,
 * which the layout renders. Everyone who may see the project gets it;
 * everyone else, and everyone while projects are off, gets the 404 page.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import type { SearchParams } from '@/lib/search-params';

import { projectPageMetadata, requireProject } from '../../../_projects/load-project';
import TaskList from './task-list';

/**
 * Page metadata: "Tasks · <project> · Adiutor" (the project layout adds
 * the rest) for those who may see the project, and the 404 page's title for
 * everyone else.
 */
// i18n-check t('tasks.list.title')
export const generateMetadata = projectPageMetadata(async () => {
  const t = await getTranslations('tasks.list');
  return { title: t('title') };
});

/**
 * Loads the project and shows its Tasks table.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the project's key.
 * @param props.searchParams - Query parameters: the search, the filters, and the table's sort and
 *   page (see `TaskList`).
 */
async function ProjectTasks({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ key }, query] = await Promise.all([params, searchParams]);
  const { project, permissions, actor } = await requireProject(key);
  return (
    <TaskList
      projectKey={project.key}
      archived={project.archived}
      permissions={permissions}
      actor={actor}
      searchParams={query}
    />
  );
}

/**
 * A project's Tasks page.
 */
export default function ProjectTasksPage({
  params,
  searchParams,
}: PageProps<'/projects/[key]/tasks'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <ProjectTasks params={params} searchParams={searchParams} />
    </Suspense>
  );
}
