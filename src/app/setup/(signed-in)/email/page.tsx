/**
 * @file The guided setup's fourth step, served at `/setup/email`: Settings' own
 * cards for the mail server and incoming mail, and for signing in with GitHub
 * or Google. It can be skipped.
 */
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import { setupPath } from '@/lib/setup';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { isSetupStepSet } from '@/server/setup';

import EmailSettingsCard from '../../../(app)/admin/settings/email/email-card';
import SignInProvidersCard from '../../../(app)/admin/settings/sign-in/sign-in-providers-card';
import OtherAddressNotice from '../../other-address-notice';
import SetupStepHeader from '../../setup-step-header';
import PassStepForm from '../pass-step-form';

/**
 * Page metadata: the step's name for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.steps.email.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.email.pageTitle',
);

/**
 * Shows the two cards, each under an anchor of its own, so confirming with
 * the second step comes back to it here instead of in Settings.
 */
async function EmailStep() {
  const actor = await requireGlobalPermission('staff:manage');
  const isSet = await isSetupStepSet(appContext, actor, 'email');
  return (
    <>
      <SetupStepHeader step="email" />
      <OtherAddressNotice origin={new URL(appContext.baseUrl).origin} />
      <EmailSettingsCard id="setup-email" returnTo={setupPath('email')} />
      <SignInProvidersCard id="setup-providers" returnTo={setupPath('email')} />
      <PassStepForm step="email" isSet={isSet} />
    </>
  );
}

/** The fourth step's page. The cards bring their own text. */
export default function SetupEmailPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.actions', 'setup.otherAddress']}>
        <EmailStep />
      </ClientMessages>
    </Suspense>
  );
}
