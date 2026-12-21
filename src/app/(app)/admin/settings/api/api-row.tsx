/**
 * @file The row that turns access tokens (the API, decision 0081) on or off,
 * on Settings' Integrations tab and in the guided setup. Its text comes from
 * `admin.settings.api`.
 */
import { getTranslations } from 'next-intl/server';

import SettingRow from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';

import { setApiEnabledAction } from './actions';

/**
 * The row, with a confirmation before the API is turned off.
 *
 * @param props - Component props.
 * @param props.on - Whether it's on now.
 * @param props.name - What the row is called; "Access tokens" by default.
 * @param props.note - What it's for; what tokens may do by default.
 * @returns The row, for a `SettingList`.
 */
export default async function ApiRow({
  on,
  name = undefined,
  note = undefined,
}: {
  on: boolean;
  name?: string;
  note?: string;
}) {
  const t = await getTranslations('admin.settings.api');
  const shownName = name ?? t('tokens');
  return (
    <SettingRow name={shownName} value={<OnOffBadge on={on} />} note={note ?? t('tokensNote')}>
      <SettingSwitch
        name={shownName}
        on={on}
        action={setApiEnabledAction}
        turnOff={{ title: t('turnOffTitle'), description: t('turnOffDescription') }}
      />
    </SettingRow>
  );
}
