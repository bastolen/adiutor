/**
 * @file The API card of Settings' Integrations tab: whether people may make
 * access tokens and use them with the API (decision 0081). Staff Admins only
 * (`staff:manage`).
 */
import { getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import { getApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';

import { setApiEnabledAction } from './actions';

/**
 * Loads and shows the card, with one row that turns access tokens on or
 * off. Its text comes from `admin.settings.api`.
 */
export default async function ApiCard() {
  const t = await getTranslations('admin.settings.api');
  const actor = await requireGlobalPermission('staff:manage');
  const on = await getApiEnabled(appContext, actor);
  return (
    <Card id="api" title={t('title')} description={t('description')} flush>
      <SettingList>
        <SettingRow name={t('tokens')} value={<OnOffBadge on={on} />} note={t('tokensNote')}>
          <SettingSwitch
            name={t('tokens')}
            on={on}
            action={setApiEnabledAction}
            turnOff={{ title: t('turnOffTitle'), description: t('turnOffDescription') }}
          />
        </SettingRow>
      </SettingList>
    </Card>
  );
}
