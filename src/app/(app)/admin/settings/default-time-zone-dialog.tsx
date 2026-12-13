/**
 * @file The dialog that changes Adiutor's default time zone, on the General tab of Settings.
 */
'use client';

import { useTranslations } from 'next-intl';

import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import type { TimeZoneOption } from '@/lib/i18n/time-zones';
import useTimeZoneChoices from '@/lib/i18n/use-time-zone-choices';

import { saveDefaultTimeZoneAction } from './actions';

/** Props for {@link DefaultTimeZoneDialog}. */
interface DefaultTimeZoneDialogProps {
  /** Adiutor's default zone now. */
  defaultTimeZone: string;
  /** Every zone to pick from, by region, with its offset now (`timeZoneOptions`, made on the server). */
  options: readonly TimeZoneOption[];
}

/**
 * The Default time zone row's Edit button and its dialog: a select with the
 * zones under their regions' headings (`useTimeZoneChoices`) and a search
 * field, the list being long.
 */
export default function DefaultTimeZoneDialog({
  defaultTimeZone,
  options,
}: DefaultTimeZoneDialogProps) {
  const t = useTranslations('admin.settings.general.timeZone');
  const choices = useTimeZoneChoices(options);
  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={saveDefaultTimeZoneAction}
      saveLabel={t('save')}
    >
      <SelectField
        label={t('label')}
        name="defaultTimeZone"
        options={choices}
        defaultValue={defaultTimeZone}
      />
    </SettingDialog>
  );
}
