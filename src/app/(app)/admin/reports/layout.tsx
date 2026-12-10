/**
 * @file Layout of the Reports pages (decision 0061): the heading with its
 * tabs, then the page. Every staff role gets here (`reports:view`), to the
 * SLA report (`/admin/reports`) and the Requests report
 * (`/admin/reports/requests`); while logging time is on (decision 0066),
 * also to the hours report (`/admin/reports/hours`), which checks its own
 * readers (`getHoursReport`).
 */
import { Suspense } from 'react';

import { PageHeaderSkeleton } from '@/components/ui/skeleton';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { showsHoursReport } from '@/server/hours';
import { globalPermissionMetadata } from '@/server/page-metadata';

import ReportsHeader from './reports-header';

/**
 * Metadata: nothing of its own for those who may see the reports
 * (`reports:view`), so its pages keep their titles; for everyone else, who
 * get the 404 page, every page below it has the 404 page's title.
 */
export const generateMetadata = globalPermissionMetadata('reports:view');

/**
 * Checks the viewer may see the reports (the 404 page otherwise) and shows
 * the header, with the Hours tab when they get the hours report.
 */
async function ReportsHeaderLoader() {
  const actor = await requireGlobalPermission('reports:view');
  return <ReportsHeader showsHours={await showsHoursReport(appContext, actor)} />;
}

/**
 * The Reports header above its pages.
 */
export default function ReportsLayout({ children }: LayoutProps<'/admin/reports'>) {
  return (
    <>
      <Suspense fallback={<PageHeaderSkeleton />}>
        <ReportsHeaderLoader />
      </Suspense>
      {children}
    </>
  );
}
