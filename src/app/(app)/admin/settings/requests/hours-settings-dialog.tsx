/**
 * @file The dialog that changes the settings of logged time and reserved
 * hours (decisions 0066 and 0068), on the Requests tab of Settings: whether
 * the staff log time on requests, what it's rounded up to, what a company's
 * reserved hours are low below, and which emails about reserved hours go
 * out. Its text comes from `admin.settings.requests.time`, which the page
 * passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import CheckboxField from '@/components/ui/checkbox-field';
import DurationFields from '@/components/ui/duration-fields';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import {
  HOURS_NOTICE_KINDS,
  type HoursNoticeSwitches,
  LOW_MAX_HOURS,
  TIME_ROUNDINGS,
  type TimeRounding,
} from '@/lib/hours';

import { setHoursSettingsAction } from './actions';

/** Props for {@link HoursSettingsDialog}. */
interface HoursSettingsDialogProps {
  /** Whether the staff log time now. */
  enabled: boolean;
  /** What logged time is rounded up to now, in minutes. */
  rounding: TimeRounding;
  /** What reserved hours are low below now, in minutes. */
  lowMinutes: number;
  /** Which emails about reserved hours go out now. */
  emails: HoursNoticeSwitches;
}

/**
 * The row's Edit button and its dialog: a checkbox that turns logging time
 * on or off, a select for what each entry is rounded up to, the hours and
 * minutes reserved hours are low below and a checkbox for each email about
 * reserved hours.
 */
export default function HoursSettingsDialog({
  enabled,
  rounding,
  lowMinutes,
  emails,
}: HoursSettingsDialogProps) {
  const t = useTranslations('admin.settings.requests.time');
  const emailsHintId = useId();
  const roundings = TIME_ROUNDINGS.map((minutes) => ({
    value: String(minutes),
    label: t('roundingOption', { minutes }),
  }));

  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={setHoursSettingsAction}
      saveLabel={t('save')}
    >
      <CheckboxField
        name="enabled"
        value="yes"
        label={t('enabledLabel')}
        description={t('enabledHint')}
        defaultChecked={enabled}
      />
      <SelectField
        label={t('roundingLabel')}
        name="rounding"
        options={roundings}
        defaultValue={String(rounding)}
        description={t('roundingHint')}
      />
      <DurationFields
        legend={t('lowLabel')}
        hoursName="lowHours"
        minutesName="lowMinutes"
        maxHours={LOW_MAX_HOURS}
        minutes={lowMinutes}
        description={t('lowHint')}
      />
      <fieldset className="flex flex-col gap-3" aria-describedby={emailsHintId}>
        <legend className="mb-1 text-sm font-medium text-foreground">{t('emailsLegend')}</legend>
        <p id={emailsHintId} className="text-xs text-muted-foreground">
          {t('emailsHint')}
        </p>
        {HOURS_NOTICE_KINDS.map((kind) => (
          <CheckboxField
            key={kind}
            name="emails"
            value={kind}
            label={t(`emails.${kind}`)}
            description={t(`emailsHints.${kind}`)}
            defaultChecked={emails[kind]}
          />
        ))}
      </fieldset>
    </SettingDialog>
  );
}
