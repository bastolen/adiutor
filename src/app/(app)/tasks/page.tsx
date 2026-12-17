/**
 * @file My tasks, served at `/tasks` (decision 0088): the tasks assigned to
 * the reader across the projects they work on, in a table like a project's
 * Tasks table (`my-task-list.tsx`), with each task's project. Everyone gets
 * it while projects are on, with nothing in it for someone who's assigned
 * nothing; the navigation and the dashboard link to it only for those who
 * may be assigned a task (`showsMyTasks`). While projects are off it's the
 * 404 page, like every project page. A task's own page is under it
 * (`/tasks/ABC-12`).
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import PageHeader from '@/components/ui/page-header';
import { PageSkeleton } from '@/components/ui/skeleton';
import type { SearchParams } from '@/lib/search-params';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { checkedPageMetadata } from '@/server/page-metadata';
import { readProjectsEnabled } from '@/server/projects';

import MyTaskList from './my-task-list';

/**
 * Page metadata: "My tasks · Adiutor" while projects are on, and the 404
 * page's title while they're off, when everyone gets the 404 page.
 */
// i18n-check t('tasks.mine.title')
export const generateMetadata = checkedPageMetadata('tasks.mine.title', async () =>
  (await readProjectsEnabled(appContext.db)) ? {} : null,
);

/**
 * Reads the reader and shows the header and the table of their tasks, or
 * the 404 page while projects are off.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: the search, the filters, and the table's sort and
 *   page (see `MyTaskList`).
 */
async function MyTasks({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('tasks.mine');
  const actor = await getActor();
  if (!(await readProjectsEnabled(appContext.db))) {
    notFound();
  }
  return (
    <>
      <PageHeader title={t('title')} description={t('description')} />
      <MyTaskList actor={actor} searchParams={await searchParams} />
    </>
  );
}

/**
 * The My tasks page.
 */
export default function MyTasksPage({ searchParams }: PageProps<'/tasks'>) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <MyTasks searchParams={searchParams} />
    </Suspense>
  );
}
