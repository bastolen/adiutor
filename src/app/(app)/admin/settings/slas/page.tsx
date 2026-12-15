/**
 * @file The SLAs tab of Settings, served at `/admin/settings/slas`: the SLAs
 * companies are given (decision 0061), and, once there is one, the Working
 * time card with the business hours and closed days their times are counted
 * with. Platform Admins only (`staff:manage`). The heading and tabs come from the Settings
 * layout.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { SLA_CLOSED_DAYS_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { listRequestTypes } from '@/server/requests';
import { getBusinessHours, listClosedDays, listSlas } from '@/server/slas';

import SlasCard from './slas-card';
import WorkingTimeCard from './working-time-card';

/**
 * Page metadata: "SLAs · Settings · Adiutor" for those who may see the page
 * (`staff:manage`), and the 404 page's title for everyone else, who get the 404 page.
 */
// i18n-check t('admin.settings.slas.title')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'admin.settings.slas.title',
);

/**
 * Loads and shows the SLAs and what their times are counted with. Its text
 * comes from `admin.settings.slas`, which the dialogs also get through
 * `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: the state of the closed days' table.
 */
async function SlaSettings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireGlobalPermission('staff:manage');
  const requested = parseTableState(SLA_CLOSED_DAYS_TABLE, await searchParams);
  const [slas, types, hours, days] = await Promise.all([
    listSlas(appContext, actor),
    listRequestTypes(appContext, actor),
    getBusinessHours(appContext, actor),
    listClosedDays(appContext, actor, requested),
  ]);
  const url = createPageUrl('/admin/settings/slas', {}, await getTranslations('tables'));
  return (
    <ClientMessages namespaces={['admin.settings.slas', 'slas']}>
      <SlasCard
        slas={slas}
        types={types.map(({ key, name, archived }) => ({ key, name, archived }))}
      />
      {/* What SLA times are counted with matters only once there is an SLA, archived ones too. */}
      {slas.length > 0 && (
        <WorkingTimeCard
          hours={hours}
          timeZone={hours.timeZone}
          days={days}
          table={url.table(SLA_CLOSED_DAYS_TABLE, { ...requested, page: days.page })}
        />
      )}
    </ClientMessages>
  );
}

/**
 * The SLAs tab of Settings.
 */
export default function SlaSettingsPage({ searchParams }: PageProps<'/admin/settings/slas'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <SlaSettings searchParams={searchParams} />
    </Suspense>
  );
}
