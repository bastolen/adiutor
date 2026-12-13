/**
 * @file The dialog that changes Adiutor's languages, on the General tab of Settings: which ones
 * it offers, and its default (decision 0029). Its text comes from
 * `admin.settings.general.languages` (through `ClientMessages`) and `common.language`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { useStaffName } from '@/components/brand/staff-name';
import DefaultLanguageField from '@/components/language/default-language-field';
import LanguageFlag from '@/components/language/language-flag';
import CheckboxField from '@/components/ui/checkbox-field';
import SettingDialog from '@/components/ui/setting-dialog';
import { type Locale, LOCALE_NAMES, LOCALES } from '@/lib/i18n/locales';

import { saveLanguagesAction } from './actions';

/** Props for {@link LanguagesDialog}. */
interface LanguagesDialogProps {
  /** Adiutor's default language now. */
  defaultLocale: Locale;
  /** The languages it offers now. */
  offered: readonly Locale[];
}

/**
 * A checkbox per language, each with its flag and named in itself, then the
 * default language select. The default is always on: its checkbox is checked
 * and off, says why, and follows the select as it changes; the select offers
 * only the languages that are checked.
 *
 * @param props - Component props.
 * @param props.defaultLocale - Adiutor's default language now.
 * @param props.offered - The languages it offers now.
 */
function LanguagesFields({ defaultLocale, offered }: LanguagesDialogProps) {
  const t = useTranslations('admin.settings.general.languages');
  const [checked, setChecked] = useState<readonly Locale[]>(offered);
  const [chosenDefault, setChosenDefault] = useState<Locale>(defaultLocale);
  /**
   * Whether a language is on in the form: checked, or the default.
   *
   * @param locale - The language.
   * @returns Whether it's on.
   */
  const isOn = (locale: Locale) => locale === chosenDefault || checked.includes(locale);

  return (
    <>
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('offeredLabel')}</legend>
        {LOCALES.map((locale) => {
          const isDefault = locale === chosenDefault;
          return (
            <CheckboxField
              key={locale}
              name="offered"
              value={locale}
              checked={isOn(locale)}
              disabled={isDefault}
              onChange={(event) => {
                const on = event.currentTarget.checked;
                setChecked((current) =>
                  on ? [...current, locale] : current.filter((value) => value !== locale),
                );
              }}
              label={
                <span className="inline-flex items-center gap-2">
                  <LanguageFlag locale={locale} />
                  <span lang={locale}>{LOCALE_NAMES[locale]}</span>
                </span>
              }
              description={isDefault ? t('alwaysOn') : undefined}
            />
          );
        })}
      </fieldset>
      <DefaultLanguageField
        value={chosenDefault}
        onValueChange={setChosenDefault}
        languages={LOCALES.filter(isOn)}
        description={t('defaultHint')}
      />
    </>
  );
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
      <LanguagesFields defaultLocale={defaultLocale} offered={offered} />
    </SettingDialog>
  );
}
