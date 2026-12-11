/**
 * @file The Incoming mail card's content while the server's environment
 * chooses the mailbox (`IMAP_URL` with `EMAIL_REPLY_ADDRESS`): what it
 * chose, without its password, and that it can't be changed here. Its text
 * comes from `admin.settings.email.incoming`.
 */
import { useTranslations } from 'next-intl';

import Alert from '@/components/ui/alert';
import { DescriptionList, DescriptionRow } from '@/components/ui/description-list';
import SetByEnvironment from '@/components/ui/set-by-environment';
import type { ImapView } from '@/lib/incoming-mail';

/**
 * What the environment chose.
 *
 * @param props - Props.
 * @param props.view - The mailbox, without its password; `null` when its URL can't be read.
 */
export default function EnvironmentIncomingMail({ view }: { view: ImapView | null }) {
  const t = useTranslations('admin.settings.email.incoming');
  if (view === null) {
    return <Alert tone="info">{t('unreadable')}</Alert>;
  }
  return (
    <SetByEnvironment variable="IMAP_URL">
      <DescriptionList>
        <DescriptionRow term={t('host')}>
          <span className="wrap-anywhere">{view.host}</span>
        </DescriptionRow>
        <DescriptionRow term={t('port')}>{view.port}</DescriptionRow>
        <DescriptionRow term={t('security')}>{t(`securities.${view.security}`)}</DescriptionRow>
        <DescriptionRow term={t('signsIn')}>
          <span className="wrap-anywhere">{view.username}</span>
        </DescriptionRow>
        <DescriptionRow term={t('replyAddress')}>
          <span className="wrap-anywhere">{view.replyAddress}</span>
        </DescriptionRow>
      </DescriptionList>
    </SetByEnvironment>
  );
}
