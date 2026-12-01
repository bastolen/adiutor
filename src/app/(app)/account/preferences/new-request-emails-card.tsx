/**
 * @file The "Emails about new requests" card on the Preferences tab, for the
 * staff who work on requests: whether they get an email about each new
 * request someone else raises, and a button to turn that on or off. Those
 * emails' footers link here (`#new-request-emails`). Text from
 * `account.profile`.
 */
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';

import { NEW_REQUEST_EMAILS_SECTION } from '../account-messages';
import { newRequestEmailsAction } from '../actions';

/**
 * Says what the emails about new requests are and whether they're on, with
 * the button that switches them (the action's message is the toast). Built
 * like the card for emails about requests, so the two read alike.
 *
 * @param props - Component props.
 * @param props.on - Whether the staff member gets them now.
 */
export default function NewRequestEmailsCard({ on }: { on: boolean }) {
  const t = useTranslations('account.profile');
  return (
    <Card
      id={NEW_REQUEST_EMAILS_SECTION}
      title={t('newRequestEmailsTitle')}
      description={t('newRequestEmailsDescription')}
      actions={
        on ? (
          <Badge tone="success">{t('requestEmailsOn')}</Badge>
        ) : (
          <Badge>{t('requestEmailsOff')}</Badge>
        )
      }
    >
      <div className="flex justify-end">
        <RowAction
          action={newRequestEmailsAction}
          fields={{ on: on ? 'false' : 'true' }}
          label={on ? t('requestEmailsTurnOff') : t('requestEmailsTurnOn')}
        />
      </div>
    </Card>
  );
}
