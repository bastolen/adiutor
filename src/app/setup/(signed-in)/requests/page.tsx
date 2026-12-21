/**
 * @file The guided setup's sixth step, served at `/setup/requests`: Settings'
 * card for requests, with projects as its last row, and its Attachments card.
 * It can be skipped.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import { setupPath } from '@/lib/setup';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getProjectsEnabled } from '@/server/projects';
import { isSetupStepSet } from '@/server/setup';

import AttachmentSettingsCard from '../../../(app)/admin/settings/attachments/attachments-card';
import ProjectsRow from '../../../(app)/admin/settings/projects-row';
import RequestBasicsCard from '../../../(app)/admin/settings/requests/request-basics-card';
import SetupStepHeader from '../../setup-step-header';
import PassStepForm from '../pass-step-form';

/**
 * Page metadata: the step's name for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.steps.requests.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.requests.pageTitle',
);

/**
 * Shows the two cards. The card for requests is called Requests here, since
 * Basics is a step of its own.
 */
async function RequestsStep() {
  const actor = await requireGlobalPermission('staff:manage');
  const [t, isSet, projectsOn] = await Promise.all([
    getTranslations('admin.settings.tabs'),
    isSetupStepSet(appContext, actor, 'requests'),
    getProjectsEnabled(appContext, actor),
  ]);
  return (
    <>
      <SetupStepHeader step="requests" />
      <RequestBasicsCard id="setup-requests" actor={actor} title={t('requests')}>
        <ProjectsRow on={projectsOn} />
      </RequestBasicsCard>
      {/* Checking an SFTP storage opens a connection to another server: the rest doesn't wait for it. */}
      <Suspense fallback={<PageSkeleton header={false} />}>
        <AttachmentSettingsCard id="setup-attachments" returnTo={setupPath('requests')} />
      </Suspense>
      <PassStepForm step="requests" isSet={isSet} />
    </>
  );
}

/** The sixth step's page. The cards bring their own text. */
export default function SetupRequestsPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.actions']}>
        <RequestsStep />
      </ClientMessages>
    </Suspense>
  );
}
