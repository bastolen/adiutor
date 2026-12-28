/**
 * @file The Apps card of Settings' Integrations tab: the staff's own apps, which
 * people connect to their accounts (decision 0086; a company's are on its Apps tab),
 * with adding one (each app's page stays at `/admin/settings/apps/[appId]`).
 * Staff Admins only (`staff:manage`).
 */
import { getTranslations } from 'next-intl/server';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import { getApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { requestStaffName } from '@/server/branding';
import { listApps } from '@/server/oauth';

import AppList from '../../../_apps/app-list';
import { appListPath } from '../../../_apps/paths';

/**
 * Loads and shows the apps. Adding one needs a recent second step, so the card
 * asks for it before the dialog opens, and comes back to the card. Coming
 * back from removing an app (`?appRemoved=1`), a toast says so.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: `appRemoved`.
 */
export default async function AppsCard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('apps');
  const actor = await requireGlobalPermission('staff:manage');
  const { appRemoved } = await searchParams;
  const [apps, apiOn, staff] = await Promise.all([
    listApps(appContext, actor),
    getApiEnabled(appContext, actor),
    requestStaffName(),
  ]);
  return (
    <ClientMessages namespaces={['apps']}>
      {appRemoved && <ToastOnArrival message={t('remove.removedToast')} param="appRemoved" />}
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={appListPath(null)}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <AppList apps={apps} apiOn={apiOn} staff={staff} company={null} />
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}
