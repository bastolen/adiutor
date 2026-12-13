/**
 * @file The dialog that keeps every page in light or dark mode, or lets each
 * person choose (decision 0053). Its text comes from
 * `admin.settings.appearance.theme`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';

import { THEME_ICONS } from '@/components/theme/theme-options';
import RadioField from '@/components/ui/radio-field';
import SettingDialog from '@/components/ui/setting-dialog';
import { type ForcedTheme, THEME_MODE_CHOICES, type ThemeModeChoice } from '@/lib/theme';

import { saveForcedThemeAction } from './actions';

/**
 * The Light and dark mode row's Edit button and its dialog: three choices,
 * each with what it means. Every page, this one included, shows the new mode
 * from the next render.
 *
 * @param props - Component props.
 * @param props.saved - The mode every page is kept in, or `null` for both.
 */
export default function ThemeDialog({ saved }: { saved: ForcedTheme | null }) {
  const t = useTranslations('admin.settings.appearance.theme');
  const current: ThemeModeChoice = saved ?? 'both';

  return (
    <SettingDialog
      name={t('title')}
      description={t('description')}
      action={saveForcedThemeAction}
      saveLabel={t('save')}
    >
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-sm font-medium text-foreground">{t('legend')}</legend>
        {THEME_MODE_CHOICES.map((choice) => {
          // The icons the theme choices show: both is following the device.
          const Icon = THEME_ICONS[choice === 'both' ? 'system' : choice];
          return (
            <RadioField
              key={choice}
              name="theme"
              value={choice}
              label={t(`${choice}.label`)}
              description={t(`${choice}.description`)}
              leading={<Icon aria-hidden="true" className="size-5 text-muted-foreground" />}
              defaultChecked={current === choice}
            />
          );
        })}
      </fieldset>
    </SettingDialog>
  );
}
