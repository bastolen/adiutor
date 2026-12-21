/**
 * @file The guided setup's fifth step, served at `/setup/branding`: Settings'
 * Branding card, with light and dark mode as its last row. It can be skipped.
 */
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getForcedTheme } from '@/server/branding';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getStaffSettings } from '@/server/people/staff';
import { isSetupStepSet } from '@/server/setup';

import BrandingCard from '../../../(app)/admin/settings/appearance/branding-card';
import ThemeRow from '../../../(app)/admin/settings/appearance/theme-row';
import SetupStepHeader from '../../setup-step-header';
import PassStepForm from '../pass-step-form';

/**
 * Page metadata: the step's name for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.steps.branding.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.branding.pageTitle',
);

/** Loads the mode every page is kept in, and shows the card. */
async function BrandingStep() {
  const actor = await requireGlobalPermission('staff:manage');
  const [isSet, forced, { name }] = await Promise.all([
    isSetupStepSet(appContext, actor, 'branding'),
    getForcedTheme(appContext, actor),
    getStaffSettings(appContext, actor),
  ]);
  return (
    <>
      <SetupStepHeader step="branding" />
      <BrandingCard id="setup-branding" actor={actor} forced={forced} staff={name}>
        <ThemeRow forced={forced} />
      </BrandingCard>
      <PassStepForm step="branding" isSet={isSet} />
    </>
  );
}

/** The fifth step's page. The card brings its own text, the last row's included. */
export default function SetupBrandingPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.actions']}>
        <BrandingStep />
      </ClientMessages>
    </Suspense>
  );
}
