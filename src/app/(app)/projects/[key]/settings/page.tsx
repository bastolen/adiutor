/**
 * @file A project's Settings, served at `/projects/[key]/settings`
 * (decision 0088). The staff who manage the project (`project:manage`)
 * change its name, its lead, who's in it and whether it's archived; they
 * and its lead (`project:edit`) its description, milestones and labels. A
 * lead who doesn't manage it sees only what they may edit. While it's
 * archived nobody edits it, so the staff who manage it see its milestones
 * and labels as lists only. Everyone else gets the 404 page.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { PageSkeleton } from '@/components/ui/skeleton';
import type { ProjectPermission } from '@/lib/authz/projects';
import ClientMessages from '@/lib/i18n/client-messages';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import {
  listLeadChoices,
  listProjectChoices,
  listProjectLabels,
  listProjectMilestones,
  type ProjectChoices,
} from '@/server/projects';

import { projectPageMetadata, requireProject } from '../../../_projects/load-project';
import ArchiveCard from './archive-card';
import CompaniesCard from './companies-card';
import DeleteCard from './delete-card';
import DetailsCard from './details-card';
import LabelsCard from './labels-card';
import MembersCard from './members-card';
import MilestonesCard from './milestones-card';

/** Who opens the Settings: the staff who manage the project, and its lead. */
const SETTINGS_PERMISSIONS: readonly ProjectPermission[] = ['project:manage', 'project:edit'];

/** Nobody to choose from: while it's archived, nobody is brought in. */
const NO_CHOICES: ProjectChoices = { members: [], companies: [] };

/**
 * Page metadata: "Settings · <project> · Adiutor" (the project layout adds
 * the rest) for those who may open the page, and the 404 page's title for
 * everyone else, who get the 404 page.
 */
// i18n-check t('projects.settings.title')
export const generateMetadata = projectPageMetadata(async () => {
  const t = await getTranslations('projects.settings');
  return { title: t('title') };
}, SETTINGS_PERMISSIONS);

/**
 * Loads the project and the choices its dialogs offer, and shows the cards
 * the reader may use. Its text comes from `projects.settings`, which the
 * dialogs and the level selects also get through `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the project's key.
 */
async function Settings({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const { project, permissions, actor } = await requireProject(key, SETTINGS_PERMISSIONS);
  const manages = permissions.has('project:manage');
  const edits = permissions.has('project:edit');
  // The milestones and labels are listed for whoever opens the Settings, also the staff who manage
  // an archived project, where nobody edits it (it doesn't grant `project:edit`), and changed only by whoever edits it now.
  const listsContent = edits || manages;
  const changesContent = edits && !project.archived;
  const [leadChoices, choices, milestones, labels] = await Promise.all([
    manages ? listLeadChoices(appContext, actor, project.key) : [],
    manages && !project.archived ? listProjectChoices(appContext, actor, project.key) : NO_CHOICES,
    listsContent ? listProjectMilestones(appContext, actor, project.key) : [],
    listsContent ? listProjectLabels(appContext, actor, project.key) : [],
  ]);
  const { archived } = project;
  const summary = { key: project.key, name: project.name, archived };

  return (
    <ClientMessages namespaces={['projects.settings', 'projects.levels']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        // Each control adds its card's anchor.
        returnTo={`/projects/${project.key}/settings`}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <DetailsCard project={project} manages={manages} edits={edits} leadChoices={leadChoices} />
        {listsContent && (
          <>
            <MilestonesCard project={summary} milestones={milestones} changes={changesContent} />
            <LabelsCard project={summary} labels={labels} changes={changesContent} />
          </>
        )}
        {manages && (
          <>
            <MembersCard
              project={summary}
              members={project.members}
              choices={choices.members}
              canAddSelf={project.mayAddSelf}
            />
            <CompaniesCard
              project={summary}
              companies={project.companies}
              choices={choices.companies}
            />
            <ArchiveCard
              project={{ ...summary, deletionPlanned: project.deletionDueAt !== null }}
            />
            {archived && project.deletionDueAt === null && permissions.has('project:delete') && (
              <DeleteCard project={summary} />
            )}
          </>
        )}
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/**
 * The project's Settings page.
 */
export default function ProjectSettingsPage({ params }: PageProps<'/projects/[key]/settings'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <Settings params={params} />
    </Suspense>
  );
}
