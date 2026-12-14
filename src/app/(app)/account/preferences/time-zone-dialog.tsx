/**
 * @file The dialog that chooses the user's time zone, on the account's
 * Preferences tab.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import Button from '@/components/ui/button';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import { useTransientState } from '@/components/ui/use-transient-state';
import { compareTimeZoneOptions, type TimeZoneOption, timeZoneOption } from '@/lib/i18n/time-zones';
import useBrowserTimeZone from '@/lib/i18n/use-browser-time-zone';
import useTimeZoneChoices from '@/lib/i18n/use-time-zone-choices';

import { TIME_ZONE_SAVED_PATH } from '../account-sections';
import { saveTimeZoneAction } from '../actions';

/** Props for {@link TimeZoneDialog}. */
interface TimeZoneDialogProps {
  /** The account's zone, or Adiutor's default while it has none: what the select starts on. */
  timeZone: string;
  /** Every zone to pick from, by region, with its offset now (`timeZoneOptions`, made on the server). */
  options: readonly TimeZoneOption[];
}

/**
 * The select and the browser-zone button, inside the dialog so their state
 * starts from what's saved every time it opens.
 *
 * The list comes from the server, so the page and the browser agree on it,
 * with each zone under its region's heading (`useTimeZoneChoices`); it has a
 * search field, being long. A browser may name its zone in a way the
 * server's list doesn't (an older or a newer name, like `Asia/Kolkata`): that
 * zone is added to the list, in its place.
 *
 * @param props - Component props.
 * @param props.timeZone - The account's zone, or Adiutor's default.
 * @param props.options - Every zone to pick from.
 */
function TimeZoneFields({ timeZone, options }: TimeZoneDialogProps) {
  const t = useTranslations('account.profile');
  const browser = useBrowserTimeZone();
  const [chosen, setChosen] = useTransientState(timeZone);
  const zones = useMemo(() => {
    if (!browser || options.some(({ value }) => value === browser)) {
      return options;
    }
    return [...options, timeZoneOption(browser, new Date())].sort(compareTimeZoneOptions);
  }, [browser, options]);
  const choices = useTimeZoneChoices(zones);

  return (
    <>
      <SelectField
        label={t('timeZoneLabel')}
        name="timeZone"
        options={choices}
        value={chosen}
        onValueChange={setChosen}
        description={browser ? t('browserTimeZone', { zone: browser }) : ''}
      />
      {browser && (
        <div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setChosen(browser)}
            disabled={chosen === browser}
            focusableWhenDisabled
          >
            {t('useBrowserTimeZone')}
          </Button>
        </div>
      )}
    </>
  );
}

/**
 * The Time zone row's button and its dialog: a zone select, starting on the
 * account's zone each time it opens, and a button that picks this browser's
 * zone (it stays, focusable but unavailable, once that zone is chosen, so
 * focus stays where it was). Saving reloads the page at the address
 * `TIME_ZONE_SAVED_PATH` names, so every page kept alive shows the new times,
 * where the page says it's saved, so the dialog stays busy until then. A
 * refusal stays in the dialog.
 *
 * @param props - Component props.
 * @param props.timeZone - The account's zone, or Adiutor's default.
 * @param props.options - Every zone to pick from.
 */
export default function TimeZoneDialog({ timeZone, options }: TimeZoneDialogProps) {
  const t = useTranslations('account.profile');
  return (
    <SettingDialog
      name={t('timeZoneTitle')}
      description={t('timeZoneDescription')}
      action={saveTimeZoneAction}
      saveLabel={t('saveTimeZone')}
      loadOnSuccess={TIME_ZONE_SAVED_PATH}
    >
      <TimeZoneFields timeZone={timeZone} options={options} />
    </SettingDialog>
  );
}
