/**
 * @file Form for the business hours and working days SLA times are counted
 * with, on the Requests tab of Settings. Its text comes from
 * `admin.settings.requests.businessHours`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';

import Button from '@/components/ui/button';
import CheckboxField from '@/components/ui/checkbox-field';
import ResultAlert from '@/components/ui/result-alert';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import TextField from '@/components/ui/text-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import { formatWeekday } from '@/lib/format';
import { type BusinessHours, clockTime, WEEKDAYS } from '@/lib/slas';

import { setBusinessHoursAction } from './actions';

/**
 * The opening and closing times (time fields on a 24-hour clock as the
 * browser shows them) and a checkbox per day of the week, Monday first, with
 * a save button. Saving says so in a toast; errors stay in the form, as
 * alert and toast.
 *
 * The form isn't cleared after a save (`resetOnSuccess: false`): it edits a
 * saved setting, and clearing would put the fields back on what the page
 * showed when it loaded, not what was just saved.
 *
 * @param props - Component props.
 * @param props.hours - The business hours now.
 */
export default function BusinessHoursForm({ hours }: { hours: BusinessHours }) {
  const t = useTranslations('admin.settings.requests.businessHours');
  const locale = useLocale();
  const hintId = useId();
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    setBusinessHoursAction,
    null,
    { resetOnSuccess: false },
  );

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        <ResultAlert result={result} />
        <div className="grid gap-4 sm:max-w-md sm:grid-cols-2">
          <TextField
            label={t('opensAt')}
            name="opensAt"
            type="time"
            defaultValue={clockTime(hours.opensAt)}
            required
            disabled={changesOff}
          />
          <TextField
            label={t('closesAt')}
            name="closesAt"
            type="time"
            defaultValue={clockTime(hours.closesAt)}
            required
            disabled={changesOff}
          />
        </div>
        <fieldset aria-describedby={hintId} className="flex flex-col gap-3">
          <legend className="mb-1 text-sm font-medium text-foreground">{t('workingDays')}</legend>
          <p id={hintId} className="mb-2 text-xs text-muted-foreground">
            {t('workingDaysHint')}
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {WEEKDAYS.map((day) => (
              <CheckboxField
                key={day}
                name="workingDays"
                value={String(day)}
                defaultChecked={hours.workingDays.includes(day)}
                disabled={changesOff}
                label={formatWeekday(day, locale)}
              />
            ))}
          </div>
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
