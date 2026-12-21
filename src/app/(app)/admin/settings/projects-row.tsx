/**
 * @file The row for whether the staff run projects (decision 0088), used in
 * the Basics card of Settings' General tab and wherever else projects are
 * switched on or off: an on or off badge with the switch. Its text comes
 * from `admin.settings.general`, which the page passes through `ClientMessages`.
 */
import { getTranslations } from 'next-intl/server';

import SettingRow from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';

import { setProjectsEnabledAction } from './actions';

/**
 * The row, with a confirmation before projects are turned off.
 *
 * @param props - Component props.
 * @param props.on - Whether projects are on now.
 * @returns The row, for a `SettingList`.
 */
export default async function ProjectsRow({ on }: { on: boolean }) {
  const t = await getTranslations('admin.settings.general');
  return (
    <SettingRow
      name={t('projects.title')}
      value={<OnOffBadge on={on} />}
      note={t('projects.description')}
    >
      <SettingSwitch
        name={t('projects.title')}
        on={on}
        action={setProjectsEnabledAction}
        turnOff={{
          title: t('projects.turnOffTitle'),
          description: t('projects.turnOffDescription'),
        }}
      />
    </SettingRow>
  );
}
