/**
 * @file The "Default language" select: Adiutor's own language for everyone
 * who hasn't chosen one (the `staff.default_locale` setting), in the setup's
 * Basics step and the Languages dialog in Settings. Read it with
 * `field(formData, 'defaultLocale')`.
 */
'use client';

import { useTranslations } from 'next-intl';

import SelectField from '@/components/ui/select-field';
import { isLocale, type Locale } from '@/lib/i18n/locales';

import LANGUAGE_OPTIONS from './language-options';

/** Props of {@link DefaultLanguageField}. */
interface DefaultLanguageFieldProps {
  /** The language chosen: the form follows it for the offered languages. */
  value: Locale;
  /** Called with the language once one is chosen. */
  onValueChange: (locale: Locale) => void;
  /** The languages to choose from: the offered ones. */
  languages: readonly Locale[];
  /** Help text under the field, if any. */
  description?: string;
  /** Classes for its width; at most 20rem when left out. */
  className?: string;
}

/**
 * A select named `defaultLocale` with the languages to choose from, each with
 * its flag and named in itself.
 */
export default function DefaultLanguageField({
  value,
  onValueChange,
  languages,
  description = undefined,
  className = 'sm:max-w-xs',
}: DefaultLanguageFieldProps) {
  const t = useTranslations('common.language');
  return (
    <SelectField
      label={t('defaultLabel')}
      name="defaultLocale"
      options={LANGUAGE_OPTIONS.filter(
        ({ value: option }) => isLocale(option) && languages.includes(option),
      )}
      value={value}
      onValueChange={(chosen) => {
        if (isLocale(chosen)) {
          onValueChange(chosen);
        }
      }}
      description={description}
      className={className}
    />
  );
}
