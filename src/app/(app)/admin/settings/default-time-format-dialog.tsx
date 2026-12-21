/**
 * @file The dialog that chooses the default time format (decision 0095), on
 * the General tab of Settings. Its text comes from
 * `admin.settings.general.timeFormat`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import SettingDialog from '@/components/ui/setting-dialog';
import type { DefaultTimeFormat } from '@/lib/i18n/time-formats';

import { saveDefaultTimeFormatAction } from './actions';
import TimeFormatFields from './time-format-fields';

/** The card the page comes back to once the format is saved. */
const SAVED_PATH = '/admin/settings#general-basics';

/**
 * The Default time format row's Edit button and its dialog. Saving loads the page afresh, so no page kept alive still shows times in
 * the old format.
 *
 * @param props - Component props.
 * @param props.saved - The default time format now.
 */
export default function DefaultTimeFormatDialog({ saved }: { saved: DefaultTimeFormat }) {
  const t = useTranslations('admin.settings.general.timeFormat');

  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={saveDefaultTimeFormatAction}
      saveLabel={t('save')}
      loadOnSuccess={SAVED_PATH}
    >
      <TimeFormatFields legend={t('legend')} saved={saved} />
    </SettingDialog>
  );
}
