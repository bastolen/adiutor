/**
 * @file The API card of Settings' Integrations tab (decision 0081): whether
 * people may make access tokens and use them with the API. Staff Admins only
 * (`staff:manage`).
 */
import { getTranslations } from 'next-intl/server';

import Card from '@/components/ui/card';
import ClientMessages from '@/lib/i18n/client-messages';
import { getApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';

import ApiSettingsForm from './api-settings-form';

/** Loads and shows the API setting. Its text comes from `admin.settings.api`. */
export default async function ApiSettingsCard() {
  const t = await getTranslations('admin.settings.api');
  const actor = await requireGlobalPermission('staff:manage');
  const enabled = await getApiEnabled(appContext, actor);
  return (
    <ClientMessages namespaces={['admin.settings.api']}>
      <Card id="api" title={t('title')} description={t('description')}>
        <ApiSettingsForm enabled={enabled} />
      </Card>
    </ClientMessages>
  );
}
