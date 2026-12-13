/**
 * @file What the server's environment chose as the mailbox (`IMAP_URL` with
 * `EMAIL_REPLY_ADDRESS`), without its password, in the Incoming mail row's
 * View dialog. Its text comes from `admin.settings.email.incoming`.
 */
import { useTranslations } from 'next-intl';

import { DescriptionList, DescriptionRow } from '@/components/ui/description-list';
import type { ImapView } from '@/lib/incoming-mail';

/**
 * The details.
 *
 * @param props - Props.
 * @param props.view - The mailbox, without its password.
 */
export default function IncomingMailDetails({ view }: { view: ImapView }) {
  const t = useTranslations('admin.settings.email.incoming');
  return (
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
  );
}
