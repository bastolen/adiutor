/**
 * @file The dialog that changes the business hours and working days SLA
 * times are counted with, on the SLAs tab of Settings. Its text comes from
 * `admin.settings.slas.businessHours`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';

import CheckboxField from '@/components/ui/checkbox-field';
import SettingDialog from '@/components/ui/setting-dialog';
import TextField from '@/components/ui/text-field';
import { formatWeekday } from '@/lib/format';
import { type BusinessHours, clockTime, WEEKDAYS } from '@/lib/slas';

import { setBusinessHoursAction } from './actions';

/** Props for {@link BusinessHoursDialog}. */
interface BusinessHoursDialogProps {
  /** The business hours now. */
  hours: BusinessHours;
  /** The zone they're in: Adiutor's default. */
  timeZone: string;
}

/**
 * The row's Edit button and its dialog: the opening and closing times (time
 * fields on a 24-hour clock as the browser shows them) and a checkbox per
 * day of the week, Monday first.
 */
export default function BusinessHoursDialog({ hours, timeZone }: BusinessHoursDialogProps) {
  const t = useTranslations('admin.settings.slas.businessHours');
  const locale = useLocale();
  const hintId = useId();
  return (
    <SettingDialog
      name={t('title')}
      description={t('description', { zone: timeZone })}
      action={setBusinessHoursAction}
      saveLabel={t('save')}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('opensAt')}
          name="opensAt"
          type="time"
          defaultValue={clockTime(hours.opensAt)}
          required
        />
        <TextField
          label={t('closesAt')}
          name="closesAt"
          type="time"
          defaultValue={clockTime(hours.closesAt)}
          required
        />
      </div>
      <fieldset aria-describedby={hintId} className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium text-foreground">{t('workingDays')}</legend>
        <p id={hintId} className="mb-2 text-xs text-muted-foreground">
          {t('workingDaysHint')}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {WEEKDAYS.map((day) => (
            <CheckboxField
              key={day}
              name="workingDays"
              value={String(day)}
              defaultChecked={hours.workingDays.includes(day)}
              label={formatWeekday(day, locale)}
            />
          ))}
        </div>
      </fieldset>
    </SettingDialog>
  );
}
