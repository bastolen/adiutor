/**
 * @file The page that creates a task in a project, served at
 * `/projects/[key]/tasks/new` (decision 0088), under the project's header
 * (which keeps its Tasks tab current). With `?parent=ABC-3` (Add with
 * details on a task's Subtasks card) it creates a subtask of that task,
 * when the reader may add one to it; any other parent is left out. With
 * `?request=AD-142` (Turn into a task on a request's Tasks card, decision
 * 0090) the form starts with the request's title and description, and the
 * new task is linked to it, when the reader may link it; any other request
 * is left out, without saying why. For whoever works on the project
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
import { searchParam, type SearchParams } from '@/lib/search-params';
import { mayCreateTask, projectTasksPath } from '@/lib/tasks';
import appContext from '@/server/app-context';
import { attachmentsOn } from '@/server/attachments';
import { requestForNewTask } from '@/server/request-tasks';
import { taskForNewSubtask } from '@/server/tasks';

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
 * @param props.searchParams - Query parameters: `parent`, the task the new one is a subtask of,
 *   and `request`, the request it's made from.
 */
async function NewTask({
  params,
  searchParams,
}: {
  params: Promise<{ key: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ key }, query, t] = await Promise.all([
    params,
    searchParams,
    getTranslations('tasks.new'),
  ]);
  const { project, permissions, actor } = await requireProject(key);
  if (!opensNewTask(permissions, project.archived)) {
    notFound();
  }
  const asked = searchParam(query.parent);
  const parent =
    asked && mayCreateTask(permissions)
      ? await taskForNewSubtask(appContext, actor, project.key, asked)
      : null;
  const askedRequest = searchParam(query.request);
  const request =
    askedRequest && mayCreateTask(permissions)
      ? await requestForNewTask(appContext, actor, { project: project.key, request: askedRequest })
      : null;
  let notice: string | null = null;
  if (project.archived) {
    notice = t('archived');
  } else if (actor.signedInAs) {
    notice = t('signedInAs', { name: displayName(actor) });
  }
  // Files go with the description, while people can attach files (decision 0089).
  const on = notice === null ? await attachmentsOn(appContext) : null;

  let description = t('description');
  if (parent) {
    description = t('subtaskDescription', { reference: parent.reference, title: parent.title });
  } else if (request?.internal) {
    // Only the staff read an internal request, and everyone in the project will read the task.
    description = t('internalRequestDescription', {
      reference: request.reference,
      title: request.title,
    });
  } else if (request) {
    description = t('requestDescription', { reference: request.reference, title: request.title });
  }

  return (
    <Card title={parent ? t('subtaskTitle') : t('title')} description={description}>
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
          <NewTaskForm
            projectKey={project.key}
            parent={parent?.reference ?? null}
            request={request}
            attaching={on && { maxFileMb: on.maxFileMb }}
          />
        </ClientMessages>
      )}
    </Card>
  );
}

/**
 * The new-task page: a form as wide as it needs, against the column's left
 * edge.
 */
export default function NewTaskPage({
  params,
  searchParams,
}: PageProps<'/projects/[key]/tasks/new'>) {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Suspense fallback={<FormSkeleton />}>
        <NewTask params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
