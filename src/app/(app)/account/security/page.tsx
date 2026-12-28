/**
 * @file The Security page of the account, served at `/account/security`:
 * passkeys, two-step verification, connected provider accounts, the
 * password and whether staff may sign in as the user (rows of one card),
 * access tokens, the apps connected to the account (decision 0086), and deactivating the account (signed-in devices are on the Activity tab). Users whose role
 * requires MFA are sent here until they've set it up (a passkey or an
 * authenticator app; email codes don't count for them). Changing how they
 * sign in, and deactivating the account, needs a confirmation with their
 * second step from the last 15 minutes; starting a change without one sends
 * them to the step-up page first (`RecentConfirmationProvider`), which comes
 * back to the card they started in (its anchor, e.g. `#passkeys`), as does
 * connecting GitHub, Google or Microsoft (`#connected-accounts`, where the card says how
 * it went). A staff member signed in as the user sees it read-only, with a
 * note, and the passkeys' and provider accounts' names only when they're a
 * staff Admin (`personalDataShown`, which `getSecurityOverview` applies).
 */
import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Alert from '@/components/ui/alert';
import { PageSkeleton } from '@/components/ui/skeleton';
import { personalDataShown } from '@/lib/authz/impersonation';
import {
  emailCodeStatus,
  mfaDowngradeBlocks,
  mfaGivingProviders,
  mustSetUpMfa,
} from '@/lib/authz/mfa';
import ClientMessages from '@/lib/i18n/client-messages';
import { SECURITY_PAGE } from '@/lib/redirect';
import type { SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import { providerList } from '@/lib/sign-in/oauth-providers';
import { listOwnApiTokens, readApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { loadSignInProviders } from '@/server/auth/providers';
import { getSecurityOverview } from '@/server/auth/security';
import { getActor } from '@/server/authz';
import { serviceErrorMessage } from '@/server/errors';
import { listOwnConnections } from '@/server/oauth';
import { soleAdminError, soleAdminOf } from '@/server/people/user-admin';

import accountMessage from '../account-messages';
import SignedInAsNote from '../signed-in-as-note';
import AccessTokensCard from './access-tokens-card';
import AppsCard from './apps-card';
import ConnectedAccountsCard from './connected-accounts-card';
import DeactivateCard from './deactivate-card';
import PasskeysCard from './passkeys-card';
import SignInCard from './sign-in-card';
import TwoFactorCard from './two-factor-card';

/**
 * Page metadata: "Security", in the request's language.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('account');
  return { title: t('security.title') };
}

/**
 * Loads the user's security settings and shows them.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: set after connecting GitHub, Google or Microsoft
 *   (`AccountParams`).
 */
async function Security({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await getActor({ allowMissingMfa: true });
  const [params, t, tAuth, locale] = await Promise.all([
    searchParams,
    getTranslations('account'),
    getTranslations('auth'),
    getLocale(),
  ]);
  const [overview, lastAdminOf, apiOn, tokens, connections, signInProviders] = await Promise.all([
    // A staff member signed in as the user sees the page read-only, with only the personal details
    // they see on the user's page: the service leaves the passkeys' and accounts' names out.
    getSecurityOverview(appContext, actor),
    // Only shown: deactivating checks again, with locks, in its own transaction.
    soleAdminOf(appContext.db, actor.id, { lock: false }),
    readApiEnabled(appContext.db),
    listOwnApiTokens(appContext, actor),
    listOwnConnections(appContext, actor),
    loadSignInProviders(appContext.db),
  ]);
  const { connected } = overview;
  const message = accountMessage(t, tAuth, params);
  // The same check that sent them here (`getActor`).
  const mustSetUp = mustSetUpMfa(actor);
  const setup = {
    authenticator: overview.mfaState.authenticator,
    passkeyCount: overview.passkeys.length,
  };
  // Accounts connected at sign-in are judged with the MFA their provider gave (stored at that
  // sign-in), which the card doesn't need: it stays on the server.
  const unconfirmed = connected
    .filter((link) => !link.confirmed)
    .map(({ id, provider, mfaVerified }) => ({ id, providerId: provider, mfaVerified }));
  const links = connected.map(({ mfaVerified, ...link }) => link);
  // Changes that would take away the MFA the user's role requires (the guards and services refuse
  // them too).
  const blocked = mfaDowngradeBlocks(
    overview.mfaState,
    actor.mfaRole,
    actor.availableProviders,
    unconfirmed,
  );
  const giving = providerList(
    mfaGivingProviders(overview.mfaState, actor.availableProviders),
    locale,
  );
  // Shown where a password or another connected account would stop provider MFA counting as the
  // MFA a role requires.
  const providerMfaOnly = t('security.providerMfaOnly', { providers: giving });
  // Why deactivating is refused while the user is the last Admin of something.
  const soleAdmin = soleAdminError('self', lastAdminOf);

  // After connecting GitHub, Google or Microsoft, the Connected accounts card says how it went.
  const showsConnectedAccounts = signInProviders.length > 0;

  return (
    <>
      {actor.signedInAs && (
        <SignedInAsNote actor={actor} shown={personalDataShown(actor)} onSecurityPage />
      )}
      {message && !showsConnectedAccounts && (
        <Alert tone={message.tone} focusOnShow>
          {message.text}
        </Alert>
      )}
      {mustSetUp && (
        <Alert tone="info" focusOnShow>
          {t('security.mustSetUp', {
            emailCodes: overview.mfaState.twoFactorEnabled ? 'true' : 'false',
          })}
        </Alert>
      )}
      {!actor.mfaEnabled && !actor.mfaRequired && (
        <Alert tone="info">{t('security.recommended')}</Alert>
      )}
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        // The page without its one-off messages (`?connected=…`); each control adds its card's anchor.
        returnTo={SECURITY_PAGE}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <PasskeysCard
          passkeys={overview.passkeys}
          removeLastBlockedReason={blocked.lastPasskey ? t('security.keepLastPasskey') : null}
        />
        <TwoFactorCard
          email={actor.email}
          enabled={overview.mfaState.twoFactorEnabled}
          authenticatorSetUp={overview.mfaState.authenticator}
          emailCodes={emailCodeStatus(setup, actor.mfaRole)}
          hasPassword={overview.mfaState.hasPassword}
          turnOffBlockedReason={blocked.turnOffTwoFactor ? t('security.keepAuthenticator') : null}
        />
        {showsConnectedAccounts && (
          <ConnectedAccountsCard
            message={message}
            providers={signInProviders}
            connected={links}
            disconnectBlocked={blocked.disconnect}
            disconnectBlockedReason={t('security.keepMfaProvider', { providers: giving })}
            connectBlocked={blocked.connectProvider}
            confirmBlocked={blocked.confirm}
            connectBlockedReason={providerMfaOnly}
          />
        )}
        <SignInCard
          hasPassword={overview.mfaState.hasPassword}
          passwordBlockedReason={blocked.setPassword ? providerMfaOnly : null}
          staffAllowed={actor.allowStaffSignIn}
        />
        {/* Only while a staff Admin allows access tokens, and once the user has the MFA their role
            requires: a token would be refused without it. */}
        {apiOn && !mustSetUp && (
          <AccessTokensCard
            tokens={tokens.map(({ id, name, start, expiresAt, lastUsedAt, scopes }) => ({
              id,
              name,
              start,
              expiresAt,
              lastUsedAt,
              changes: scopes.includes('write'),
            }))}
          />
        )}
        {/* Apps connect from the app itself, so the card has no button to add one, and shows also
            when there are none. Ending a connection needs no MFA, so it shows before setup too. */}
        {apiOn && (
          <AppsCard
            connections={connections.map(
              ({ id, appName, company, scopes, createdAt, expiresAt, lastUsedAt }) => ({
                id,
                appName,
                company,
                changes: scopes.includes('write'),
                createdAt,
                expiresAt,
                lastUsedAt,
              }),
            )}
          />
        )}
        <DeactivateCard
          hasPassword={overview.mfaState.hasPassword}
          blockedReason={soleAdmin ? serviceErrorMessage(soleAdmin, locale) : null}
        />
      </RecentConfirmationProvider>
    </>
  );
}

/**
 * The Security page of the account. Its cards' text comes with it
 * (`account`, and `auth` for the messages of refused sign-in changes).
 */
export default function SecurityPage({ searchParams }: PageProps<'/account/security'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <ClientMessages namespaces={['account', 'auth']}>
        <Security searchParams={searchParams} />
      </ClientMessages>
    </Suspense>
  );
}
