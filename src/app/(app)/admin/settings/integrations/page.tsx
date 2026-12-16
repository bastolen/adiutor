/**
 * @file The Integrations tab of Settings, served at
 * `/admin/settings/integrations`: how other systems work with Adiutor. First
 * the webhooks (`../webhooks/`, whose pages keep their own address, with this
 * tab current there), then the apps people connect (`../apps/`, same), then the API card: whether people may use access tokens
 * (`../api/`). Staff Admins only (`staff:manage`). The heading and tabs come
 * from the Settings layout; decision 0083 says which settings go on this tab.
 */
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import { globalPermissionMetadata } from '@/server/page-metadata';

import ApiCard from '../api/api-card';
import AppsCard from '../apps/apps-card';
import WebhooksCard from '../webhooks/webhooks-card';

/**
 * Page metadata: "Integrations · Settings · Adiutor" for those who may see
 * the page (`staff:manage`), and the 404 page's title for everyone else, who
 * get the 404 page.
 */
// i18n-check t('admin.settings.integrations.title')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'admin.settings.integrations.title',
);

/**
 * The Integrations tab of Settings: its three cards, which show together. Each checks the permission itself.
 *
 * @param props - Page props.
 * @param props.searchParams - Query parameters: `removed` and `appRemoved`, after a webhook
 *   or an app was removed on its page.
 */
export default function IntegrationsSettingsPage({
  searchParams,
}: PageProps<'/admin/settings/integrations'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <WebhooksCard searchParams={searchParams} />
      <AppsCard searchParams={searchParams} />
      <ApiCard />
    </Suspense>
  );
}
