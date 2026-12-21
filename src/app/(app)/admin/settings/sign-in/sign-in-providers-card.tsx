/**
 * @file The "Sign in with GitHub or Google" card of Settings' General tab,
 * for staff Admins (decision 0096): a row per provider, which sets its
 * sign-in up, changes it or turns it off. While the server's environment
 * chooses a provider's credentials, its row only shows them. Every change
 * needs a recent confirmation, so the card has an anchor
 * (`#sign-in-providers`) to come back to from the step-up page.
 */
import { getTranslations } from 'next-intl/server';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Card from '@/components/ui/card';
import { SettingList } from '@/components/ui/setting-row';
import ClientMessages from '@/lib/i18n/client-messages';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { getSignInProviderSettings } from '@/server/auth/provider-settings';
import { requireGlobalPermission } from '@/server/authz';

import ProviderRow from './provider-row';

/** Where the tab is, to come back to after confirming. */
const PATH = '/admin/settings';

/**
 * The card, with each provider as it's set up now.
 *
 * @returns The card.
 */
export default async function SignInProvidersCard() {
  const t = await getTranslations('admin.settings.signInProviders.card');
  const actor = await requireGlobalPermission('staff:manage');
  const providers = await getSignInProviderSettings(appContext, actor);
  return (
    <ClientMessages namespaces={['admin.settings.signInProviders']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={PATH}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <Card id="sign-in-providers" title={t('title')} description={t('description')} flush>
          <SettingList>
            {providers.map((settings) => (
              <ProviderRow key={settings.provider} settings={settings} />
            ))}
          </SettingList>
        </Card>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}
