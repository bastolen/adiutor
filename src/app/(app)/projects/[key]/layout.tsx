/**
 * @file Layout of a project's pages (its Overview, Tasks and Settings,
 * decision 0088): the project's header and tabs, then the page. Layouts
 * stay mounted while the pages under them change, so choosing a tab keeps
 * focus on it and the header doesn't reload. Each page still checks what it
 * needs. The pages' titles name the project too, then the staff ("Settings ·
 * Website relaunch · Adiutor").
 */
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageHeaderSkeleton } from '@/components/ui/skeleton';
import { forTitleTemplate } from '@/lib/branding';
import { requestStaffName } from '@/server/branding';

import { projectPageMetadata, requireProject } from '../../_projects/load-project';
import DeletionNotice from './deletion-notice';
import ProjectHeader from './project-header';

/**
 * Titles that name the project, so browser tabs, history and the route
 * announcer tell projects apart. The pages below give their own part
 * ("Settings"); the project's first page, which the template doesn't reach,
 * names the project itself. The same check as the pages comes first (once
 * per request), so a project's name never reaches someone who may not see
 * it: then every page is "Not found · Adiutor", like the 404 page they get.
 * The template is a message (`projects.titleTemplate`), so each language
 * orders its parts.
 */
export const generateMetadata = projectPageMetadata(async (project): Promise<Metadata> => {
  const [t, staff] = await Promise.all([getTranslations('projects'), requestStaffName()]);
  return {
    title: {
      template: t('titleTemplate', {
        project: forTitleTemplate(project.name),
        staff: forTitleTemplate(staff),
      }),
      default: project.name,
    },
  };
});

/**
 * Loads the project (the 404 page when the reader can't see it) and shows
 * its header, with the notice below it while its deletion is planned.
 *
 * @param props - Component props.
 * @param props.params - Route parameters.
 */
async function ProjectHeaderLoader({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { project, permissions } = await requireProject(key);
  return (
    <>
      <ProjectHeader
        projectKey={project.key}
        name={project.name}
        archived={project.archived}
        permissions={permissions}
      />
      {project.deletionDueAt && (
        <DeletionNotice
          project={project.key}
          dueAt={project.deletionDueAt}
          mayCancel={permissions.has('project:delete')}
        />
      )}
    </>
  );
}

/**
 * The project's header above its pages.
 */
export default function ProjectLayout({ children, params }: LayoutProps<'/projects/[key]'>) {
  return (
    <>
      <Suspense fallback={<PageHeaderSkeleton />}>
        <ProjectHeaderLoader params={params} />
      </Suspense>
      {children}
    </>
  );
}
