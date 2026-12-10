/**
 * @file Form for the settings of logged time and reserved hours (decisions
 * 0066 and 0068), on the Requests tab of Settings: whether the staff log
 * time on requests, what it's rounded up to, what a company's reserved hours
 * are low below, and which emails about reserved hours go out. Its text comes
 * from `admin.settings.requests.time`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useId } from 'react';

import Button from '@/components/ui/button';
import CheckboxField from '@/components/ui/checkbox-field';
import DurationFields from '@/components/ui/duration-fields';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import {
  HOURS_NOTICE_KINDS,
  type HoursNoticeSwitches,
  LOW_MAX_HOURS,
  TIME_ROUNDINGS,
  type TimeRounding,
} from '@/lib/hours';

import { setHoursSettingsAction } from './actions';

/** Props for {@link HoursSettingsForm}. */
interface HoursSettingsFormProps {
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
 * A checkbox that turns logging time on or off, a select for what each
 * entry is rounded up to, the hours and minutes reserved hours are low below
 * and a checkbox for each email about reserved hours, with a save button.
 * Saving says so in a toast; errors stay in the form, as alert and toast.
 *
 * The form isn't cleared after a save (`resetOnSuccess: false`): it edits a
 * saved setting, and clearing would put the select back on what the page
 * showed when it loaded, not what was just saved.
 *
 * @param props - Component props.
 * @param props.enabled - Whether the staff log time now.
 * @param props.rounding - What it's rounded up to now.
 * @param props.lowMinutes - What reserved hours are low below now, in minutes.
 * @param props.emails - Which emails about reserved hours go out now.
 */
export default function HoursSettingsForm({
  enabled,
  rounding,
  lowMinutes,
  emails,
}: HoursSettingsFormProps) {
  const t = useTranslations('admin.settings.requests.time');
  const emailsHintId = useId();
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    setHoursSettingsAction,
    null,
    { resetOnSuccess: false },
  );
  const roundings = TIME_ROUNDINGS.map((minutes) => ({
    value: String(minutes),
    label: t('roundingOption', { minutes }),
  }));

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        <ResultAlert result={result} />
        <CheckboxField
          name="enabled"
          value="yes"
          label={t('enabledLabel')}
          description={t('enabledHint')}
          defaultChecked={enabled}
          disabled={changesOff}
        />
        <div className="sm:max-w-xs">
          <SelectField
            label={t('roundingLabel')}
            name="rounding"
            options={roundings}
            defaultValue={String(rounding)}
            description={t('roundingHint')}
            disabled={changesOff}
          />
        </div>
        <DurationFields
          legend={t('lowLabel')}
          hoursName="lowHours"
          minutesName="lowMinutes"
          maxHours={LOW_MAX_HOURS}
          minutes={lowMinutes}
          description={t('lowHint')}
          disabled={changesOff}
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
              disabled={changesOff}
            />
          ))}
        </fieldset>
        <div>
          <Button type="submit" loading={pending} disabled={changesOff}>
            {t('save')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
