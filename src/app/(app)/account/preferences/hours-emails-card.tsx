/**
 * @file The "Emails about reserved hours" card on the Preferences tab, for
 * the staff who keep reserved hours and the Admins of a company with a
 * bundle (decision 0071): whether they get the emails, and a button to turn
 * them on or off. Those emails' footers link here (`#hours-emails`). Text
 * from `account.profile`.
 */
import { useTranslations } from 'next-intl';

import Badge from '@/components/ui/badge';
import Card from '@/components/ui/card';
import RowAction from '@/components/ui/row-action';
import type { HoursNoticeAudience } from '@/lib/hours';

import { HOURS_EMAILS_SECTION } from '../account-messages';
import { hoursEmailsAction } from '../actions';

/**
 * Says what the emails about reserved hours are, for the staff about every
 * company and for a company's Admin about theirs, and whether they're on,
 * with the button that switches them (the action's message is the toast).
 * Built like the cards for emails about requests, so they read alike.
 *
 * @param props - Component props.
 * @param props.audience - Whether the user chooses them as staff or as a company's Admin.
 * @param props.on - Whether they get them now.
 */
export default function HoursEmailsCard({
  audience,
  on,
}: {
  audience: HoursNoticeAudience;
  on: boolean;
}) {
  const t = useTranslations('account.profile');
  return (
    <Card
      id={HOURS_EMAILS_SECTION}
      title={t('hoursEmailsTitle')}
      description={t('hoursEmailsDescription', { audience })}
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
          action={hoursEmailsAction}
          fields={{ on: on ? 'false' : 'true' }}
          label={on ? t('requestEmailsTurnOff') : t('requestEmailsTurnOn')}
        />
      </div>
    </Card>
  );
}
