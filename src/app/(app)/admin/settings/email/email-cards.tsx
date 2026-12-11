/**
 * @file The email cards of Settings' Integrations tab, for staff Admins: the
 * mail server emails go out through and their sender (decision 0045), and
 * the mailbox emailed replies are read from (Incoming mail). While the
 * server's environment chooses one (`SMTP_URL`, `IMAP_URL`), its card only
 * shows it. Saving needs a recent confirmation, so each card has an anchor
 * (`#mail-server`, `#incoming-mail`) to come back to from the step-up page.
 * The mail server card was the Email tab, whose address now leads to it
 * (decision 0055).
 */
import { getTranslations } from 'next-intl/server';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Card from '@/components/ui/card';
import ClientMessages from '@/lib/i18n/client-messages';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getIncomingMailSettings } from '@/server/incoming-mail';
import { getSmtpSettings } from '@/server/smtp';

import EnvironmentIncomingMail from './environment-incoming-mail';
import EnvironmentMailServer from './environment-mail-server';
import IncomingMailForm from './incoming-mail-form';
import MailServerForm from './mail-server-form';

/** Where the tab is, to come back to after confirming. */
const PATH = '/admin/settings/integrations';

/**
 * The mail server and Incoming mail cards, each with the saved settings or
 * the environment's.
 *
 * @returns The cards.
 */
export default async function EmailSettingsCards() {
  const t = await getTranslations('admin.settings.email');
  const actor = await requireGlobalPermission('staff:manage');
  const [settings, incoming] = await Promise.all([
    getSmtpSettings(appContext, actor),
    getIncomingMailSettings(appContext, actor),
  ]);
  const { server } = settings;
  return (
    <ClientMessages namespaces={['admin.settings.email']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={PATH}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <Card id="mail-server" title={t('server.title')} description={t('server.description')}>
          {server.source === 'environment' ? (
            <EnvironmentMailServer view={server.view} sender={settings.senderInUse} />
          ) : (
            <MailServerForm
              current={server.view}
              environmentSender={settings.environmentSender}
              production={settings.production}
            />
          )}
        </Card>
        <Card
          id="incoming-mail"
          title={t('incoming.title')}
          description={t('incoming.description')}
        >
          {incoming.mailbox.source === 'environment' ? (
            <EnvironmentIncomingMail view={incoming.mailbox.view} />
          ) : (
            <IncomingMailForm current={incoming.mailbox.view} />
          )}
        </Card>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}
