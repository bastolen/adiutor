/**
 * @file A company's Apps tab, served at `/companies/[companyId]/apps`
 * (decision 0106): the apps only the company's people can connect, for its
 * Admins and staff Admins (`company:apps`) while the API is on; the 404 page
 * for everyone else.
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { PageSkeleton } from '@/components/ui/skeleton';
import ToastOnArrival from '@/components/ui/toast-on-arrival';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireCompanyAccess } from '@/server/authz';
import { listApps, showsCompanyApps } from '@/server/oauth';
import { companyPermissionMetadata } from '@/server/page-metadata';

import AppList from '../../../_apps/app-list';
import { appListPath } from '../../../_apps/paths';

/**
 * Page metadata: "Apps" in the company's title template for those who manage
 * its apps (also over the 404 page while the API is off, which tells them
 * nothing new), and the 404 page's title for everyone else.
 */
// i18n-check t('apps.company.title')
export const generateMetadata = companyPermissionMetadata('company:apps', 'apps.company.title');

/**
 * Loads and shows the company's apps. Adding one needs a recent second step,
 * so the card asks for it before the dialog opens, and comes back to the
 * card. Coming back from removing an app (`?appRemoved=1`), a toast says so.
 *
 * @param props - Component props.
 * @param props.params - Route parameters: the company's ID or URL name.
 * @param props.searchParams - Query parameters: `appRemoved`.
 */
async function CompanyApps({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ companyId }, { appRemoved }] = await Promise.all([params, searchParams]);
  const { actor, company, permissions } = await requireCompanyAccess(companyId, 'company:apps');
  if (!(await showsCompanyApps(appContext, { permissions }))) {
    notFound();
  }
  const [apps, t] = await Promise.all([
    listApps(appContext, actor, company.id),
    getTranslations('apps.remove'),
  ]);
  return (
    <ClientMessages namespaces={['apps']}>
      {appRemoved && <ToastOnArrival message={t('removedToast')} param="appRemoved" />}
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={appListPath(company.slug)}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <AppList
          apps={apps}
          company={{
            slug: company.slug,
            name: company.name,
            deactivated: company.deactivatedAt !== null,
          }}
        />
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/**
 * The Apps tab.
 */
export default function CompanyAppsPage({
  params,
  searchParams,
}: PageProps<'/companies/[companyId]/apps'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <CompanyApps params={params} searchParams={searchParams} />
    </Suspense>
  );
}
