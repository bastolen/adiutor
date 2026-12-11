/**
 * @file The Requests report, `/admin/reports/requests`, the Requests tab of
 * Reports: the requests raised, solved, cancelled and reopened per month and
 * how many were open at each month's end, for every company, the one chosen
 * in its Company menu, or the internal requests (`?company=`), narrowed to
 * one request type (`?type=`); the median response and solution times per
 * month; and the same per type and per company for those months or one of
 * them (`?month=`). Every staff role sees it
 * (`reports:view`); its numbers aren't links. Its text comes from
 * `admin.reports.requests`.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import FilterMenu from '@/components/ui/filter-menu';
import { PageSkeleton } from '@/components/ui/skeleton';
import { companyChoiceLabels } from '@/lib/company-choices';
import { INTERNAL_CHOICE } from '@/lib/requests';
import { type SearchParams, searchParam } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { REQUESTS_COMPANIES_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getRequestsReport } from '@/server/reports';
import { listRequestCompanies, listRequestTypes } from '@/server/requests';

import ReportTypeMenu from '../../../_slas/report-type-menu';
import RequestsMonthsCard from './months-card';
import RequestsRatingsCard from './ratings-card';
import RequestsTimesCard from './times-card';
import RequestsTotalsCard from './totals-card';

/** Page metadata: "Requests report" for the staff, the 404 page's title for everyone else. */
// i18n-check t('admin.reports.requests.title')
export const generateMetadata = globalPermissionMetadata(
  'reports:view',
  'admin.reports.requests.title',
);

/**
 * The page's address with a company, a type and a month, each kept only when given.
 *
 * @param params - The company's URL name (or `INTERNAL_CHOICE`), the type's key and the month.
 * @param params.company - The company, if any.
 * @param params.type - The type, if any.
 * @param params.month - The month of the totals, if any.
 * @returns The address.
 */
function requestsReportPath({
  company,
  type,
  month,
}: {
  company?: string;
  type?: string;
  month?: string;
}): string {
  const query = new URLSearchParams(
    Object.entries({ company, type, month }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  ).toString();
  return query ? `/admin/reports/requests?${query}` : '/admin/reports/requests';
}

/**
 * Loads and shows the report, with its Company and Type menus.
 *
 * @param props - Component props.
 * @param props.searchParams - The page's query parameters: the company, the type, the month and
 *   the companies table's state.
 */
async function RequestsReportLoader({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireGlobalPermission('reports:view');
  const [query, t, tCommon, tTables, companies, types] = await Promise.all([
    searchParams,
    getTranslations('admin.reports.requests'),
    getTranslations('common'),
    getTranslations('tables'),
    listRequestCompanies(appContext, actor),
    listRequestTypes(appContext, actor),
  ]);
  // A company or a type counts only when it's one the menus offer.
  const companyParam = searchParam(query.company);
  const company =
    companyParam === INTERNAL_CHOICE
      ? INTERNAL_CHOICE
      : companies.find(({ slug }) => slug === companyParam)?.slug;
  const type = types.find(({ key }) => key === searchParam(query.type))?.key;
  const companiesRequested = parseTableState(REQUESTS_COMPANIES_TABLE, query);
  const report = await getRequestsReport(appContext, actor, {
    company,
    type,
    month: searchParam(query.month),
    companies: companiesRequested,
  });
  // A month counts only when it's one of the report's.
  const month = report.period.month ?? undefined;
  const url = createPageUrl('/admin/reports/requests', { company, type, month }, tTables);
  const companiesTable = url.table(REQUESTS_COMPANIES_TABLE, {
    ...companiesRequested,
    page: report.companies?.page ?? 1,
  });

  return (
    <>
      <RequestsMonthsCard
        report={report}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <FilterMenu
              label={t('companyFilter')}
              menuLabel={t('companyMenu')}
              options={[
                {
                  value: '',
                  label: t('allCompanies'),
                  href: requestsReportPath({ type, month }),
                  current: company === undefined,
                },
                // The staff's own requests, which have no company, come first.
                {
                  value: INTERNAL_CHOICE,
                  label: t('internal'),
                  href: requestsReportPath({ company: INTERNAL_CHOICE, type, month }),
                  current: company === INTERNAL_CHOICE,
                },
                ...companyChoiceLabels(companies, ({ name, slug }) =>
                  tCommon('companyWithUrlName', { name, urlName: slug }),
                ).map(({ slug, label }) => ({
                  value: slug,
                  label,
                  href: requestsReportPath({ company: slug, type, month }),
                  current: slug === company,
                })),
              ]}
            />
            <ReportTypeMenu
              types={types}
              chosen={type ?? null}
              hrefFor={(chosen) => requestsReportPath({ company, type: chosen, month })}
            />
          </div>
        }
      />
      <RequestsTimesCard report={report} />
      {report.ratings && (
        <RequestsRatingsCard ratings={report.ratings} timeZone={report.timeZone} />
      )}
      <RequestsTotalsCard report={report} table={companiesTable} />
    </>
  );
}

/**
 * The Requests report's page.
 */
export default function RequestsReportPage({ searchParams }: PageProps<'/admin/reports/requests'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <RequestsReportLoader searchParams={searchParams} />
    </Suspense>
  );
}
