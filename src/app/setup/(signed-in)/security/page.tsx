/**
 * @file The guided setup's second step, served at `/setup/security`: the
 * Admin's second sign-in step, which their role requires. It shows the
 * Security page's own cards for passkeys and the authenticator app, under
 * their own anchors, and goes on once the account has MFA that counts
 * (`mustSetUpMfa`, the rule that sends them here).
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { PageSkeleton } from '@/components/ui/skeleton';
import StepActions from '@/components/ui/step-actions';
import { emailCodeStatus, mfaDowngradeBlocks, mustSetUpMfa } from '@/lib/authz/mfa';
import ClientMessages from '@/lib/i18n/client-messages';
import { setupPath } from '@/lib/setup';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { getSecurityOverview } from '@/server/auth/security';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';

import PasskeysCard from '../../../(app)/account/security/passkeys-card';
import TwoFactorCard from '../../../(app)/account/security/two-factor-card';
import OtherAddressNotice from '../../other-address-notice';
import SetupStepHeader from '../../setup-step-header';

/**
 * Page metadata: "Two-step verification · Setup" for a staff Admin, the 404
 * page's title for everyone else.
 */
// i18n-check t('setup.steps.security.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.security.pageTitle',
  undefined,
  { allowMissingMfa: true },
);

/**
 * Loads the Admin's sign-in methods and shows the two cards. Taking the last
 * one away again is refused here as on the Security page
 * (`mfaDowngradeBlocks`).
 */
async function SecurityStep() {
  const actor = await requireGlobalPermission('staff:manage', { allowMissingMfa: true });
  const [t, tAccount, overview] = await Promise.all([
    getTranslations('setup'),
    getTranslations('account'),
    getSecurityOverview(appContext, actor),
  ]);
  const { mfaState, passkeys, connected } = overview;
  const blocked = mfaDowngradeBlocks(
    mfaState,
    actor.mfaRole,
    actor.availableProviders,
    connected
      .filter((link) => !link.confirmed)
      .map(({ id, provider, mfaVerified }) => ({ id, providerId: provider, mfaVerified })),
  );
  return (
    <>
      <SetupStepHeader step="security" />
      <OtherAddressNotice origin={new URL(appContext.baseUrl).origin} />
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={setupPath('security')}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <PasskeysCard
          id="setup-passkeys"
          passkeys={passkeys}
          removeLastBlockedReason={
            blocked.lastPasskey ? tAccount('security.keepLastPasskey') : null
          }
        />
        <TwoFactorCard
          id="setup-two-step"
          email={actor.email}
          enabled={mfaState.twoFactorEnabled}
          authenticatorSetUp={mfaState.authenticator}
          emailCodes={emailCodeStatus(mfaState, actor.mfaRole)}
          hasPassword={mfaState.hasPassword}
          turnOffBlockedReason={
            blocked.turnOffTwoFactor ? tAccount('security.keepAuthenticator') : null
          }
          description={t('security.authenticator')}
          setUpVariant="secondary"
        />
      </RecentConfirmationProvider>
      <StepActions
        forwardLabel={t('actions.continue')}
        forwardHref={setupPath('basics')}
        blockedReason={mustSetUpMfa(actor) ? t('security.blocked') : ''}
      />
    </>
  );
}

/**
 * The second step's page. The cards' text comes with it (`account.security`,
 * and `auth` for the messages of refused sign-in changes).
 */
export default function SetupSecurityPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.otherAddress', 'account.security', 'auth']}>
        <SecurityStep />
      </ClientMessages>
    </Suspense>
  );
}
