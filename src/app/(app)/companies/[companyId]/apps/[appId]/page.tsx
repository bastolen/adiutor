/**
 * @file The page of a company's own app, served at
 * `/companies/[companyId]/apps/[appId]` with the Apps tab current (decision
 * 0106): its details, who is connected, by name only, and the card that
 * removes it. For the company's Admins and staff Admins (`company:apps`)
 * while the API is on; anyone else, and an app that isn't the company's, gets
 * the 404 page.
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextLink from '@/components/ui/text-link';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { APP_CONNECTIONS_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireCompanyAccess } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { getApp, listAppConnections, showsCompanyApps } from '@/server/oauth';
import { companyPermissionMetadata } from '@/server/page-metadata';

import AppDetailsCard from '../../../../_apps/app-details-card';
import { appCardPath, appPath } from '../../../../_apps/paths';
import RemoveAppCard from '../../../../_apps/remove-app-card';
import AppConnectionsCard from './connections-card';

/**
 * Page metadata: "App" in the company's title template for those who manage
 * its apps, and the 404 page's title for everyone else. The title never names
 * the app, as a browser's history is read by others.
 */
// i18n-check t('apps.page.title')
export const generateMetadata = companyPermissionMetadata('company:apps', 'apps.page.title');

/**
 * Loads and shows the app and who is connected. Editing it and renewing its
 * secret need a recent second step, which its controls ask for first, coming
 * back to the page with its table as it is.
 *
 * @param props - Component props.
 * @param props.params - Route parameters.
 * @param props.searchParams - Query parameters: the table's sort and page.
 */
async function CompanyApp({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string; appId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ companyId, appId }, query] = await Promise.all([params, searchParams]);
  const { actor, company, permissions } = await requireCompanyAccess(companyId, 'company:apps');
  if (!(await showsCompanyApps(appContext, { permissions }))) {
    notFound();
  }
  const requested = parseTableState(APP_CONNECTIONS_TABLE, query);
  const [app, connections] = await Promise.all([
    getApp(appContext, actor, appId, company.id),
    listAppConnections(appContext, actor, { company: company.id, app: appId }, requested),
  ]).catch((error: unknown) => {
    if (error instanceof ServiceError && error.code === 'not_found') {
      notFound();
    }
    throw error;
  });
  const [t, tTables] = await Promise.all([getTranslations('apps.page'), getTranslations('tables')]);
  const url = createPageUrl(appPath(company.slug, app.id), {}, tTables);
  // Before `url.current()`, which holds only the tables it knows by then.
  const table = url.table(APP_CONNECTIONS_TABLE, { ...requested, page: connections.page });
  return (
    <ClientMessages namespaces={['apps']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={url.current()}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <TextLink href={appCardPath(company.slug)} className="self-start text-sm">
          {t('back')}
        </TextLink>
        <AppDetailsCard app={app} company={company.slug} />
        <AppConnectionsCard
          connections={connections}
          table={table}
          company={company.slug}
          app={{ id: app.id, name: app.name }}
        />
        <RemoveAppCard app={{ id: app.id, name: app.name }} company={company.slug} />
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/**
 * An app's page.
 */
export default function CompanyAppPage({
  params,
  searchParams,
}: PageProps<'/companies/[companyId]/apps/[appId]'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <CompanyApp params={params} searchParams={searchParams} />
    </Suspense>
  );
}
