/**
 * @file The page that creates a project, served at `/projects/new`
 * (decision 0088). For the staff who manage projects (`projects:manage`),
 * while projects are on; everyone else gets the 404 page.
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Card from '@/components/ui/card';
import PageHeader from '@/components/ui/page-header';
import { FormSkeleton, PageHeaderSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { readProjectsEnabled } from '@/server/projects';

import NewProjectForm from './new-project-form';

/**
 * Page metadata: "New project · Adiutor" for those who may see the page
 * (`projects:manage`, while projects are on), and the 404 page's title for
 * everyone else, who get the 404 page.
 */
// i18n-check t('projects.new.title')
export const generateMetadata = globalPermissionMetadata(
  'projects:manage',
  'projects.new.title',
  () => readProjectsEnabled(appContext.db),
);

/**
 * Checks the permission and that projects are on, then shows the heading
 * and the form (text from `projects.new`; the form is a client component, so
 * `projects.new.form` goes through `ClientMessages`).
 */
async function NewProject() {
  const t = await getTranslations('projects');
  await requireGlobalPermission('projects:manage');
  if (!(await readProjectsEnabled(appContext.db))) {
    notFound();
  }
  return (
    <>
      <PageHeader
        title={t('new.heading')}
        description={t('new.description')}
        back={{ href: '/projects', label: t('list.title') }}
      />
      <ClientMessages namespaces={['projects.new.form']}>
        <Card>
          <NewProjectForm />
        </Card>
      </ClientMessages>
    </>
  );
}

/**
 * The new-project page: a form as wide as it needs, against the column's
 * left edge.
 */
export default function NewProjectPage() {
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Suspense
        fallback={
          <>
            <PageHeaderSkeleton />
            <FormSkeleton />
          </>
        }
      >
        <NewProject />
      </Suspense>
    </div>
  );
}
