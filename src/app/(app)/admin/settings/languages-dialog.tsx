/**
 * @file The dialog that changes Adiutor's languages, on the General tab of Settings: which ones
 * it offers, and its default (decision 0029). Its text comes from
 * `admin.settings.general.languages` (through `ClientMessages`) and `common.language`.
 */
'use client';

import { useTranslations } from 'next-intl';

import { useStaffName } from '@/components/brand/staff-name';
import SettingDialog from '@/components/ui/setting-dialog';
import type { Locale } from '@/lib/i18n/locales';

import { saveLanguagesAction } from './actions';
import LanguagesFields from './languages-fields';

/** Props for {@link LanguagesDialog}. */
interface LanguagesDialogProps {
  /** Adiutor's default language now. */
  defaultLocale: Locale;
  /** The languages it offers now. */
  offered: readonly Locale[];
}

/**
 * The Languages row's Edit button and its dialog.
 *
 * @param props - Component props.
 * @param props.defaultLocale - Adiutor's default language now.
 * @param props.offered - The languages it offers now.
 */
export default function LanguagesDialog({ defaultLocale, offered }: LanguagesDialogProps) {
  const t = useTranslations('admin.settings.general.languages');
  const staff = useStaffName();
  return (
    <SettingDialog
      name={t('title')}
      description={t('description', { staff })}
      action={saveLanguagesAction}
      saveLabel={t('save')}
    >
      <LanguagesFields
        defaultLocale={defaultLocale}
        offered={offered}
        legend={t('offeredLabel')}
        defaultHint={t('defaultHint')}
      />
    </SettingDialog>
  );
}
