/**
 * @file The Email card of Settings' General tab, for staff Admins: a row
 * for the mail server emails go out through and their sender (decision
 * 0045), and one for the mailbox emailed replies are read from (decision
 * 0072). While the server's environment chooses one (`SMTP_URL`,
 * `IMAP_URL`), its row only shows it. Saving needs a recent confirmation, so
 * the card has an anchor (`#email-settings`) to come back to from the step-up page.
 */
import { getTranslations } from 'next-intl/server';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Alert from '@/components/ui/alert';
import Card from '@/components/ui/card';
import { SettingList } from '@/components/ui/setting-row';
import ClientMessages from '@/lib/i18n/client-messages';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getIncomingMailSettings } from '@/server/incoming-mail';
import { getSmtpSettings } from '@/server/smtp';

import IncomingMailRow from './incoming-mail-row';
import MailServerRow from './mail-server-row';

/** Where the tab is, to come back to after confirming. */
const PATH = '/admin/settings';

/**
 * The card, each row with the saved settings or the environment's. In
 * production without a mail server, a warning above the rows says that
 * nobody gets an email.
 *
 * @returns The card.
 */
export default async function EmailSettingsCard() {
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
        <Card id="email-settings" title={t('card.title')} description={t('card.description')} flush>
          {settings.production && server.source === 'settings' && server.view === null && (
            <div className="px-6 pb-6">
              <Alert tone="info">{t('server.noneWarning')}</Alert>
            </div>
          )}
          <SettingList>
            <MailServerRow
              server={server}
              sender={settings.senderInUse}
              environmentSender={settings.environmentSender}
            />
            <IncomingMailRow mailbox={incoming.mailbox} />
          </SettingList>
        </Card>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}
