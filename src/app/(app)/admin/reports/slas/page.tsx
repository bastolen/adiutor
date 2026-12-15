/**
 * @file The SLA report, `/admin/reports/slas` (decision 0061), the SLAs tab
 * of Reports: the SLA report across every company, or for the one chosen in
 * its Company menu (`?company=`), narrowed to one request type (`?type=`),
 * under the heading its layout shows (`layout.tsx`). Every staff role sees it
 * (`reports:view`) once there is an SLA (`slasInUse`), and gets the 404 page
 * before; its numbers link to the list of the requests they count. Its text
 * comes from `admin.reports` and `slas.report`.
 */
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import FilterMenu from '@/components/ui/filter-menu';
import { PageSkeleton } from '@/components/ui/skeleton';
import { companyChoiceLabels } from '@/lib/company-choices';
import { type SearchParams, searchParam } from '@/lib/search-params';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { listRequestCompanies, listRequestTypes } from '@/server/requests';
import { getSlaReport, slasInUse } from '@/server/slas';

import ReportTypeMenu from '../../../_slas/report-type-menu';
import SlaReportCard from '../../../_slas/sla-report';

/**
 * Page metadata: "SLA report" for the staff once there is an SLA, the 404
 * page's title for everyone else and before then.
 */
// i18n-check t('admin.reports.slasTitle')
export const generateMetadata = globalPermissionMetadata(
  'reports:view',
  'admin.reports.slasTitle',
  () => slasInUse(appContext.db),
);

// i18n-check doesn't follow `tReport`, so these name the keys the Company menu uses:
// i18n-check t('slas.report.companyFilter')
// i18n-check t('slas.report.companyMenu')
// i18n-check t('slas.report.allCompanies')

/**
 * The page's address with a company and a type, each kept only when given.
 *
 * @param params - The company's URL name and the type's key.
 * @param params.company - The company, if any.
 * @param params.type - The type, if any.
 * @returns The address.
 */
function reportsPath({ company, type }: { company?: string; type?: string }): string {
  const query = new URLSearchParams(
    Object.entries({ company, type }).filter(
      (entry): entry is [string, string] => entry[1] !== undefined,
    ),
  ).toString();
  return query ? `/admin/reports/slas?${query}` : '/admin/reports/slas';
}

/**
 * Loads and shows the report, with its Company and Type menus.
 *
 * @param props - Component props.
 * @param props.searchParams - The page's query parameters: `company` and `type`.
 */
async function Reports({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireGlobalPermission('reports:view');
  // Until there is an SLA, the tab isn't there, and neither is its page.
  if (!(await slasInUse(appContext.db))) {
    notFound();
  }
  const [query, tReport, tCommon, companies, types] = await Promise.all([
    searchParams,
    getTranslations('slas.report'),
    getTranslations('common'),
    listRequestCompanies(appContext, actor),
    listRequestTypes(appContext, actor),
  ]);
  // A company or a type counts only when it's one the menus offer.
  const company = companies.find(({ slug }) => slug === searchParam(query.company))?.slug;
  const type = types.find(({ key }) => key === searchParam(query.type))?.key;
  const report = await getSlaReport(appContext, actor, { company, type });

  return (
    <SlaReportCard
      id="staff-report"
      report={report}
      listPath="/requests"
      listParams={{ company }}
      filters={
        <div className="flex flex-wrap items-center gap-2">
          <FilterMenu
            label={tReport('companyFilter')}
            menuLabel={tReport('companyMenu')}
            options={[
              {
                value: '',
                label: tReport('allCompanies'),
                href: reportsPath({ type }),
                current: company === undefined,
              },
              ...companyChoiceLabels(companies, ({ name, slug }) =>
                tCommon('companyWithUrlName', { name, urlName: slug }),
              ).map(({ slug, label }) => ({
                value: slug,
                label,
                href: reportsPath({ company: slug, type }),
                current: slug === company,
              })),
            ]}
          />
          <ReportTypeMenu
            types={types}
            chosen={type ?? null}
            hrefFor={(chosen) => reportsPath({ company, type: chosen })}
          />
        </div>
      }
    />
  );
}

/**
 * The SLA report's page.
 */
export default function SlaReportPage({ searchParams }: PageProps<'/admin/reports/slas'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <Reports searchParams={searchParams} />
    </Suspense>
  );
}
