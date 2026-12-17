/**
 * @file The Emails card on the Preferences tab: one row for each kind of
 * email the user chooses (decision 0083), with whether it's on and the
 * button that turns it on or off. The footers of those emails link here
 * (`#emails`; the cards they had of their own are former anchors). Text from
 * `account.profile`.
 */
import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import type { HoursNoticeAudience } from '@/lib/hours';

import { EMAILS_SECTION, FORMER_EMAILS_SECTIONS } from '../account-sections';
import {
  hoursEmailsAction,
  newRequestEmailsAction,
  requestEmailsAction,
  taskEmailsAction,
} from '../actions';

/** Props for {@link EmailsCard}. */
interface EmailsCardProps {
  /** Whether the user gets emails about requests. */
  requestEmails: boolean;
  /** Whether the staff member gets emails about new requests; `null` for those who don't choose it. */
  newRequestEmails: boolean | null;
  /** Whether they get emails about tasks; `null` for those who see no project. */
  taskEmails: boolean | null;
  /**
   * Whether they get emails about reserved hours, and whether they choose
   * them as staff or as a company's Admin; `null` for those who don't.
   */
  hoursEmails: { audience: HoursNoticeAudience; on: boolean } | null;
}

/**
 * The rows: emails about requests (everyone), about new requests (the staff
 * who work on requests), about tasks (those who see a project) and about reserved hours (the staff who keep them
 * and the Admins of a company with a bundle). Each says what the emails are
 * and whether they're on; turning one off asks first, and the action's
 * message is the toast. The button stays where it is when its text changes,
 * so the keyboard keeps its place.
 *
 * @param props - Component props.
 * @param props.requestEmails - Whether the user gets emails about requests.
 * @param props.newRequestEmails - Whether they get emails about new requests, or `null`.
 * @param props.taskEmails - Whether they get emails about tasks, or `null`.
 * @param props.hoursEmails - Whether they get emails about reserved hours, or `null`.
 */
export default function EmailsCard({
  requestEmails,
  newRequestEmails,
  taskEmails,
  hoursEmails,
}: EmailsCardProps) {
  const t = useTranslations('account.profile');
  return (
    <Card
      id={EMAILS_SECTION}
      formerIds={FORMER_EMAILS_SECTIONS}
      title={t('emailsTitle')}
      description={t('emailsDescription')}
      flush
    >
      <SettingList>
        <SettingRow
          name={t('requestEmailsTitle')}
          value={<OnOffBadge on={requestEmails} />}
          note={t('requestEmailsDescription')}
        >
          <SettingSwitch
            name={t('requestEmailsTitle')}
            on={requestEmails}
            action={requestEmailsAction}
            turnOff={{
              title: t('requestEmailsTurnOffTitle'),
              description: t('requestEmailsTurnOffDescription'),
            }}
          />
        </SettingRow>
        {newRequestEmails !== null && (
          <SettingRow
            name={t('newRequestEmailsTitle')}
            value={<OnOffBadge on={newRequestEmails} />}
            note={t('newRequestEmailsDescription')}
          >
            <SettingSwitch
              name={t('newRequestEmailsTitle')}
              on={newRequestEmails}
              action={newRequestEmailsAction}
              turnOff={{
                title: t('newRequestEmailsTurnOffTitle'),
                description: t('newRequestEmailsTurnOffDescription'),
              }}
            />
          </SettingRow>
        )}
        {taskEmails !== null && (
          <SettingRow
            name={t('taskEmailsTitle')}
            value={<OnOffBadge on={taskEmails} />}
            note={t('taskEmailsDescription')}
          >
            <SettingSwitch
              name={t('taskEmailsTitle')}
              on={taskEmails}
              action={taskEmailsAction}
              turnOff={{
                title: t('taskEmailsTurnOffTitle'),
                description: t('taskEmailsTurnOffDescription'),
              }}
            />
          </SettingRow>
        )}
        {hoursEmails && (
          <SettingRow
            name={t('hoursEmailsTitle')}
            value={<OnOffBadge on={hoursEmails.on} />}
            note={t('hoursEmailsDescription', { audience: hoursEmails.audience })}
          >
            <SettingSwitch
              name={t('hoursEmailsTitle')}
              on={hoursEmails.on}
              action={hoursEmailsAction}
              turnOff={{
                title: t('hoursEmailsTurnOffTitle'),
                description: t('hoursEmailsTurnOffDescription'),
              }}
            />
          </SettingRow>
        )}
      </SettingList>
    </Card>
  );
}
