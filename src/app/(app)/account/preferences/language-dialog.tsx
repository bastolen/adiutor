/**
 * @file The dialog that chooses the user's language, on the account's
 * Preferences tab.
 */
'use client';

import { useTranslations } from 'next-intl';

import { useLanguageChoiceOptions } from '@/components/language/language-options';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import type { LanguageChoice, Locale } from '@/lib/i18n/locales';

import { LANGUAGE_SAVED_PATH } from '../account-sections';
import { saveLanguageAction } from '../actions';

/** Props for {@link LanguageDialog}. */
interface LanguageDialogProps {
  /** The account's saved choice: a language, or Default (`FOLLOW_DEFAULT`). */
  choice: LanguageChoice;
  /** Adiutor's default language, named in the Default option. */
  defaultLocale: Locale;
}

/**
 * The select, inside the dialog so it's mounted as the dialog opens.
 *
 * @param props - Component props.
 * @param props.choice - The saved choice.
 * @param props.defaultLocale - Adiutor's default language.
 */
function LanguageField({ choice, defaultLocale }: LanguageDialogProps) {
  const t = useTranslations('account.profile');
  const options = useLanguageChoiceOptions(defaultLocale);
  return (
    <SelectField label={t('languageLabel')} name="locale" options={options} defaultValue={choice} />
  );
}

/**
 * The Language row's button and its dialog: a select starting on the
 * account's saved choice each time it opens. Default comes first: it saves
 * no language, so the account follows Adiutor's default language, also after
 * a staff Admin changes it. Only the languages Adiutor offers are choices; a
 * saved language that's turned off starts the select on Default (decision
 * 0029; the row says so). Saving reloads the page in the new language (a soft
 * refresh would leave pages kept alive in the old one), where the page says
 * it's saved, so the dialog stays busy until then. A refusal stays in the
 * dialog.
 *
 * @param props - Component props.
 * @param props.choice - The saved choice.
 * @param props.defaultLocale - Adiutor's default language.
 */
export default function LanguageDialog({ choice, defaultLocale }: LanguageDialogProps) {
  const t = useTranslations('account.profile');
  return (
    <SettingDialog
      name={t('languageTitle')}
      description={t('languageDescription')}
      action={saveLanguageAction}
      saveLabel={t('saveLanguage')}
      loadOnSuccess={LANGUAGE_SAVED_PATH}
    >
      <LanguageField choice={choice} defaultLocale={defaultLocale} />
    </SettingDialog>
  );
}
