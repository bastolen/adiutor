/**
 * @file A project's board, served at `/projects/[key]/board` (decision
 * 0088): its tasks in a lane per status (`task-board-view.tsx`), with the
 * Tasks table's search, filters and sort, under the project's header, which
 * the layout renders. Everyone who may see the project gets it, and each
 * card's Move menu is for whoever works on it; everyone else, and everyone
 * while projects are off, gets the 404 page.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { BoardSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';

import { projectPageMetadata, requireProject } from '../../../_projects/load-project';
import TaskBoardView from '../../../_tasks/task-board-view';

/**
 * Page metadata: "Board · <project> · Adiutor" (the project layout adds
 * the rest) for those who may see the project, and the 404 page's title for
 * everyone else.
 */
// i18n-check t('tasks.board.title')
export const generateMetadata = projectPageMetadata(async () => {
  const t = await getTranslations('tasks.board');
  return { title: t('title') };
});

/**
 * Loads the project and shows its board, with the messages its browser part
 * needs.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the project's key.
 * @param props.searchParams - Query parameters: the search, the filters, the sort and the cards
 *   per lane (see `TaskBoardView`).
 */
async function ProjectBoard({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ key }, query] = await Promise.all([params, searchParams]);
  const { project, actor } = await requireProject(key);
  return (
    <ClientMessages namespaces={['tasks.board']}>
      <TaskBoardView projectKey={project.key} actor={actor} searchParams={query} />
    </ClientMessages>
  );
}

/**
 * A project's board page.
 */
export default function ProjectBoardPage({
  params,
  searchParams,
}: PageProps<'/projects/[key]/board'>) {
  return (
    <Suspense fallback={<BoardSkeleton header={false} />}>
      <ProjectBoard params={params} searchParams={searchParams} />
    </Suspense>
  );
}
