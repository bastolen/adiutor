/**
 * @file The row for light and dark mode (decision 0053), used in the Basics
 * card of Settings' General tab and wherever else the mode is chosen: the
 * mode every page is kept in, with the dialog that changes it. The client
 * code of its dialog reads `admin.settings.appearance.theme`, which the
 * page passes through `ClientMessages`.
 */
import { getTranslations } from 'next-intl/server';

import SettingRow from '@/components/ui/setting-row';
import type { ForcedTheme } from '@/lib/theme';

import ThemeDialog from './theme-dialog';

/**
 * The row: its value is the mode every page is kept in, or that each person chooses.
 *
 * @param props - Component props.
 * @param props.forced - The mode every page is kept in, or `null` for both.
 * @returns The row, for a `SettingList`.
 */
export default async function ThemeRow({ forced }: { forced: ForcedTheme | null }) {
  const t = await getTranslations('admin.settings.appearance.theme');
  return (
    <SettingRow name={t('title')} value={forced ? t(`${forced}.label`) : t('eachChooses')}>
      <ThemeDialog saved={forced} />
    </SettingRow>
  );
}
