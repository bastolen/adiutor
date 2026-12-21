/**
 * @file The fields for Adiutor's languages: which ones it offers, and its
 * default (decision 0029), in the Languages dialog on the General tab and
 * the setup's Basics step (decision 0097). Read them with
 * `formData.getAll('offered')` and `field(formData, 'defaultLocale')`: the
 * default's own checkbox is off, so it isn't sent, and the service adds it.
 * Its text comes from `admin.settings.general.languages` (through
 * `ClientMessages`) and `common.language`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import DefaultLanguageField from '@/components/language/default-language-field';
import LanguageFlag from '@/components/language/language-flag';
import CheckboxField from '@/components/ui/checkbox-field';
import { type Locale, LOCALE_NAMES, LOCALES } from '@/lib/i18n/locales';

/** Props for {@link LanguagesFields}. */
interface LanguagesFieldsProps {
  /** Adiutor's default language now. */
  defaultLocale: Locale;
  /** The languages it offers now. */
  offered: readonly Locale[];
  /** Names the checkboxes, e.g. "Offered languages". */
  legend: string;
  /** Help text under the default language. */
  defaultHint: string;
  /** Classes for the default language's width, if not its usual one. */
  defaultClassName?: string;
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
 * @param props.legend - Names the checkboxes.
 * @param props.defaultHint - Help text under the default language.
 * @param props.defaultClassName - Classes for the default language's width, if not its usual one.
 */
export default function LanguagesFields({
  defaultLocale,
  offered,
  legend,
  defaultHint,
  defaultClassName = undefined,
}: LanguagesFieldsProps) {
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
        <legend className="mb-3 text-sm font-medium text-foreground">{legend}</legend>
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
        description={defaultHint}
        className={defaultClassName}
      />
    </>
  );
}
