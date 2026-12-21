/**
 * @file The setup's Basics form: the name users see, the languages, the
 * default time zone and the default time format, in one card and saved
 * together. Its fields are the Settings dialogs' own.
 */
'use client';

import { useTranslations } from 'next-intl';

import Card from '@/components/ui/card';
import CardSection from '@/components/ui/card-section';
import loadFresh from '@/components/ui/load-fresh';
import ResultAlert from '@/components/ui/result-alert';
import SelectField from '@/components/ui/select-field';
import StepActions from '@/components/ui/step-actions';
import TextField from '@/components/ui/text-field';
import { showToastAfterLoad } from '@/components/ui/toast';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';
import type { ActionResult } from '@/lib/action-result';
import type { Locale } from '@/lib/i18n/locales';
import type { DefaultTimeFormat } from '@/lib/i18n/time-formats';
import type { TimeZoneOption } from '@/lib/i18n/time-zones';
import useTimeZoneChoices from '@/lib/i18n/use-time-zone-choices';
import { NAME_MAX_LENGTH } from '@/lib/input-rules';
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/redirect';
import { setupPath } from '@/lib/setup';

import LanguagesFields from '../../../(app)/admin/settings/languages-fields';
import TimeFormatFields from '../../../(app)/admin/settings/time-format-fields';
import saveBasicsAction from './actions';

/** Props for {@link BasicsForm}: the settings as they are now. */
interface BasicsFormProps {
  /** The name users see. */
  name: string;
  /** Adiutor's default language. */
  defaultLocale: Locale;
  /** The languages it offers. */
  offered: readonly Locale[];
  /** Its default time zone. */
  timeZone: string;
  /** Every zone to pick from (`timeZoneOptions`, made on the server). */
  timeZones: readonly TimeZoneOption[];
  /** Whether the zone is the one the Admin's browser gave, which the form says. */
  timeZoneFromBrowser: boolean;
  /** Its default time format. */
  timeFormat: DefaultTimeFormat;
}

/**
 * One card with a part for the name, one for the languages and one for the
 * times, and the step's buttons under it. Once it's saved, the page to go on
 * with (which the action gives) loads afresh and says so, and the button
 * stays busy until that page is there.
 */
export default function BasicsForm({
  name,
  defaultLocale,
  offered,
  timeZone,
  timeZones,
  timeZoneFromBrowser,
  timeFormat,
}: BasicsFormProps) {
  const t = useTranslations('setup.basics');
  const tActions = useTranslations('setup.actions');
  const choices = useTimeZoneChoices(timeZones);
  const [leaving, setLeaving] = useTransientState(false);
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    async (previous: ActionResult<string> | null, formData: FormData) => {
      const next = await saveBasicsAction(previous, formData);
      if (next.ok) {
        setLeaving(true);
        showToastAfterLoad(t('saved'));
        loadFresh(next.data ?? DEFAULT_SIGNED_IN_PATH);
      }
      return next;
    },
    null,
    { resetOnSuccess: false },
  );

  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-8">
      <ResultAlert result={result} errorsOnly />
      {/* The fields keep what they started with, so they start over once a setting was changed
          elsewhere (in Settings, or by another Admin) while this page was kept alive: saving would
          undo that change. */}
      <Card flush key={JSON.stringify([name, defaultLocale, offered, timeZone, timeFormat])}>
        <div className="divide-y divide-border">
          <CardSection headingLevel="h2" title={t('nameSection')}>
            <div className="max-w-2xl">
              <TextField
                label={t('name')}
                name="name"
                maxLength={NAME_MAX_LENGTH}
                defaultValue={name}
                autoComplete="organization"
                description={t('nameHint')}
                required
              />
            </div>
          </CardSection>
          <CardSection headingLevel="h2" title={t('languagesSection')}>
            <div className="flex max-w-2xl flex-col gap-5">
              <LanguagesFields
                defaultLocale={defaultLocale}
                offered={offered}
                legend={t('offered')}
                defaultHint={t('defaultLanguageHint')}
                defaultClassName=""
              />
            </div>
          </CardSection>
          <CardSection headingLevel="h2" title={t('timesSection')}>
            <div className="flex max-w-2xl flex-col gap-5">
              <SelectField
                label={t('timeZone')}
                name="defaultTimeZone"
                options={choices}
                defaultValue={timeZone}
                description={timeZoneFromBrowser ? t('timeZoneFromBrowser') : t('timeZoneHint')}
              />
              <TimeFormatFields
                legend={t('timeFormat')}
                description={t('timeFormatHint')}
                saved={timeFormat}
              />
            </div>
          </CardSection>
        </div>
      </Card>
      <StepActions
        back={{ href: setupPath('security'), label: tActions('back') }}
        forwardLabel={t('submit')}
        loading={pending || leaving}
      />
    </form>
  );
}
