/**
 * @file What the server's environment chose as the mail server
 * (`SMTP_URL`), without its password, and the sender emails go out from, in
 * the Mail server row's View dialog. Its text comes from
 * `admin.settings.email.server`.
 */
import { useTranslations } from 'next-intl';

import { DescriptionList, DescriptionRow } from '@/components/ui/description-list';
import type { SmtpView } from '@/lib/smtp';

/**
 * The details.
 *
 * @param props - Props.
 * @param props.view - The mail server, without its password.
 * @param props.sender - The sender emails go out from, as one line.
 */
export default function MailServerDetails({
  view,
  sender,
}: {
  view: Omit<SmtpView, 'from'>;
  sender: string;
}) {
  const t = useTranslations('admin.settings.email.server');
  return (
    <DescriptionList>
      <DescriptionRow term={t('host')}>
        <span className="wrap-anywhere">{view.host}</span>
      </DescriptionRow>
      <DescriptionRow term={t('port')}>{view.port}</DescriptionRow>
      <DescriptionRow term={t('security')}>{t(`securities.${view.security}`)}</DescriptionRow>
      <DescriptionRow term={t('signsIn')}>
        {view.username ? <span className="wrap-anywhere">{view.username}</span> : t('signsInNone')}
      </DescriptionRow>
      <DescriptionRow term={t('sender')}>
        <span className="wrap-anywhere">{sender}</span>
      </DescriptionRow>
    </DescriptionList>
  );
}
