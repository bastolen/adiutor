/**
 * @file The hours report, `/admin/reports/hours` (decisions 0066 and 0068),
 * the Hours tab of Reports while logging time is on: the hours reserved and
 * the time logged per month, the same per company for those months or one
 * of them (`?month=`), and what each company with a bundle has left today,
 * with the CSV files of the time and the bundles for those who keep
 * reserved hours. For the staff (`getHoursReport` checks `reports:view`,
 * `hours:view` and the staff's details of time); the 404 page while logging
 * time is off. Its text comes from `admin.reports.hours`.
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { HOURS_BALANCES_TABLE, HOURS_COMPANIES_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { getHoursReport } from '@/server/hours';
import { globalPermissionMetadata } from '@/server/page-metadata';

import HoursBalancesCard from './balances-card';
import HoursCompaniesCard from './companies-card';
import HoursMonthsCard from './months-card';

/** Page metadata: "Hours report" for the staff, the 404 page's title for everyone else. */
// i18n-check t('admin.reports.hours.title')
export const generateMetadata = globalPermissionMetadata(
  'reports:view',
  'admin.reports.hours.title',
);

/**
 * Loads and shows the report.
 *
 * @param props - Component props.
 * @param props.searchParams - The page's query parameters: the month and both tables' state.
 */
async function HoursReport({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireGlobalPermission('reports:view');
  const query = await searchParams;
  const companiesRequested = parseTableState(HOURS_COMPANIES_TABLE, query);
  const balancesRequested = parseTableState(HOURS_BALANCES_TABLE, query);
  const [report, tTables] = await Promise.all([
    getHoursReport(appContext, actor, {
      month: searchParam(query.month),
      companies: companiesRequested,
      balances: balancesRequested,
    }).catch((error: unknown) => {
      // Logging time is off, or a reader the report isn't for: the page isn't there.
      if (error instanceof ServiceError && ['not_found', 'forbidden'].includes(error.code)) {
        notFound();
      }
      throw error;
    }),
    getTranslations('tables'),
  ]);
  // A month counts only when it's one of the report's.
  const url = createPageUrl(
    '/admin/reports/hours',
    { month: report.period.month ?? undefined },
    tTables,
  );
  const balancesTable = url.table(HOURS_BALANCES_TABLE, {
    ...balancesRequested,
    page: report.balances.page,
  });
  const companiesTable = url.table(HOURS_COMPANIES_TABLE, {
    ...companiesRequested,
    page: report.companies.page,
  });
  return (
    <>
      <HoursMonthsCard report={report} />
      <HoursCompaniesCard report={report} table={companiesTable} />
      <HoursBalancesCard report={report} table={balancesTable} />
    </>
  );
}

/**
 * The hours report's page.
 */
export default function HoursReportPage({ searchParams }: PageProps<'/admin/reports/hours'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <HoursReport searchParams={searchParams} />
    </Suspense>
  );
}
