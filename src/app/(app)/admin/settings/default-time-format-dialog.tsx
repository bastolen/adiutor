/**
 * @file The dialog that chooses the default time format (decision 0095), on
 * the General tab of Settings. Its text comes from
 * `admin.settings.general.timeFormat`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useLocale, useTranslations } from 'next-intl';

import RadioField from '@/components/ui/radio-field';
import SettingDialog from '@/components/ui/setting-dialog';
import { exampleTime } from '@/lib/format';
import { DEFAULT_TIME_FORMATS, type DefaultTimeFormat } from '@/lib/i18n/time-formats';

import { saveDefaultTimeFormatAction } from './actions';

/** The card the page comes back to once the format is saved. */
const SAVED_PATH = '/admin/settings#general-basics';

/**
 * The Default time format row's Edit button and its dialog: three choices,
 * Automatic with what it means and each clock with a time written its way.
 * Saving loads the page afresh, so no page kept alive still shows times in
 * the old format.
 *
 * @param props - Component props.
 * @param props.saved - The default time format now.
 */
export default function DefaultTimeFormatDialog({ saved }: { saved: DefaultTimeFormat }) {
  const t = useTranslations('admin.settings.general.timeFormat');
  const locale = useLocale();

  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={saveDefaultTimeFormatAction}
      saveLabel={t('save')}
      loadOnSuccess={SAVED_PATH}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('legend')}</legend>
        {DEFAULT_TIME_FORMATS.map((choice) => (
          <RadioField
            key={choice}
            name="defaultTimeFormat"
            value={choice}
            label={t(`${choice}.label`)}
            description={choice === 'auto' ? t('auto.description') : exampleTime(locale, choice)}
            defaultChecked={saved === choice}
          />
        ))}
      </fieldset>
    </SettingDialog>
  );
}
