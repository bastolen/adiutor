/**
 * @file The page that creates a task in a project, served at
 * `/projects/[key]/tasks/new` (decision 0088), under the project's header
 * (which keeps its Tasks tab current). For whoever works on the project
 * (`project:work`, `mayCreateTask`). In an archived project nobody does, so
 * everyone who reads it gets the page with a notice that says why there's
 * no form, and so does a staff member signed in as someone, since projects
 * are only read then. Everyone else gets the 404 page, and its title.
 */
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Alert from '@/components/ui/alert';
import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import { FormSkeleton } from '@/components/ui/skeleton';
import type { ProjectPermission } from '@/lib/authz/projects';
import displayName from '@/lib/display-name';
import ClientMessages from '@/lib/i18n/client-messages';
import notFoundMetadata from '@/lib/not-found-metadata';
import { mayCreateTask, projectTasksPath } from '@/lib/tasks';
import appContext from '@/server/app-context';
import { attachmentsOn } from '@/server/attachments';

import { projectPageMetadata, requireProject } from '../../../../_projects/load-project';
import NewTaskForm from './new-task-form';

/**
 * Whether the reader may open the page: whoever may create a task in the
 * project, and, in an archived project (where nobody may), everyone who
 * reads it, who's told why.
 *
 * @param permissions - What the reader may do in the project.
 * @param archived - Whether the project is archived.
 * @returns Whether they get the page rather than the 404 page.
 */
function opensNewTask(permissions: ReadonlySet<ProjectPermission>, archived: boolean): boolean {
  return archived || mayCreateTask(permissions);
}

/**
 * Page metadata: "New task · <project> · Adiutor" (the project layout adds
 * the rest) for those who may open the page, and the 404 page's title for
 * everyone else, who get the 404 page.
 */
// i18n-check t('tasks.new.title')
export const generateMetadata = projectPageMetadata(async (project) => {
  if (!opensNewTask(new Set(project.permissions), project.archived)) {
    return notFoundMetadata();
  }
  const t = await getTranslations('tasks.new');
  return { title: t('title') };
});

/**
 * Loads the project and shows the form, or the notice that says why there
 * is none. Its text comes from `tasks.new`; the form is a client component,
 * so `tasks.new.form`, `tasks.priority` and, for its files, `attachments` go
 * through `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the project's key.
 */
async function NewTask({ params }: { params: Promise<{ key: string }> }) {
  const [{ key }, t] = await Promise.all([params, getTranslations('tasks.new')]);
  const { project, permissions, actor } = await requireProject(key);
  if (!opensNewTask(permissions, project.archived)) {
    notFound();
  }
  let notice: string | null = null;
  if (project.archived) {
    notice = t('archived');
  } else if (actor.signedInAs) {
    notice = t('signedInAs', { name: displayName(actor) });
  }
  // Files go with the description, while people can attach files (decision 0089).
  const on = notice === null ? await attachmentsOn(appContext) : null;

  return (
    <Card title={t('title')} description={t('description')}>
      {notice ? (
        <div className="flex flex-col gap-4">
          <Alert tone="info">{notice}</Alert>
          <div>
            <Button asChild variant="secondary">
              <Link href={projectTasksPath(project.key)}>{t('back')}</Link>
            </Button>
          </div>
        </div>
      ) : (
        <ClientMessages namespaces={['tasks.new.form', 'tasks.priority', 'attachments']}>
          <NewTaskForm projectKey={project.key} attaching={on && { maxFileMb: on.maxFileMb }} />
        </ClientMessages>
      )}
    </Card>
  );
}

/**
 * The new-task page: a form as wide as it needs, against the column's left
 * edge.
 */
export default function NewTaskPage({ params }: PageProps<'/projects/[key]/tasks/new'>) {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Suspense fallback={<FormSkeleton />}>
        <NewTask params={params} />
      </Suspense>
    </div>
  );
}
