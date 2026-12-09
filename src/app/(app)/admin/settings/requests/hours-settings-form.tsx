/**
 * @file Form for the settings of logged time (decision 0066), on the Requests
 * tab of Settings: whether the staff log time on requests, and what it's
 * rounded up to. Its text comes from `admin.settings.requests.time`, which
 * the page passes through `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import Button from '@/components/ui/button';
import CheckboxField from '@/components/ui/checkbox-field';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { TIME_ROUNDINGS, type TimeRounding } from '@/lib/hours';

import { setHoursSettingsAction } from './actions';

/** Props for {@link HoursSettingsForm}. */
interface HoursSettingsFormProps {
  /** Whether the staff log time now. */
  enabled: boolean;
  /** What logged time is rounded up to now, in minutes. */
  rounding: TimeRounding;
}

/**
 * A checkbox that turns logging time on or off and a select for what each
 * entry is rounded up to, with a save button. Saving says so in a toast;
 * errors stay in the form, as alert and toast.
 *
 * The form isn't cleared after a save (`resetOnSuccess: false`): it edits a
 * saved setting, and clearing would put the select back on what the page
 * showed when it loaded, not what was just saved.
 *
 * @param props - Component props.
 * @param props.enabled - Whether the staff log time now.
 * @param props.rounding - What it's rounded up to now.
 */
export default function HoursSettingsForm({ enabled, rounding }: HoursSettingsFormProps) {
  const t = useTranslations('admin.settings.requests.time');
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
        <div>
          <Button type="submit" loading={pending} disabled={changesOff}>
            {t('save')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}
