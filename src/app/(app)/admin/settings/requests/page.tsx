/**
 * @file The Requests tab of Settings, served at `/admin/settings/requests`:
 * the prefix request numbers are shown with, the request types companies
 * pick from, the tags the staff put on requests (decision 0073), SLAs (decision 0061) with the business hours and closed days
 * their times are counted with, and the settings of logged time (decision
 * 0066). Platform Admins only (`staff:manage`).
 * The heading and tabs come from the Settings layout.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import Card from '@/components/ui/card';
import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { SLA_CLOSED_DAYS_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getHoursSettings } from '@/server/hours';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getStaffSettings } from '@/server/people/staff';
import { listRequestTypes, listTags } from '@/server/requests';
import { getBusinessHours, listClosedDays, listSlas } from '@/server/slas';

import BusinessHoursForm from './business-hours-form';
import ClosedDaysCard from './closed-days-card';
import HoursSettingsForm from './hours-settings-form';
import RequestPrefixForm from './request-prefix-form';
import RequestTypesCard from './request-types-card';
import SlasCard from './slas-card';
import TagsCard from './tags-card';

/**
 * Page metadata: "Requests · Settings · Adiutor" for those who may see the
 * page (`staff:manage`), and the 404 page's title for everyone else, who get the 404 page.
 */
// i18n-check t('admin.settings.requests.title')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'admin.settings.requests.title',
);

/**
 * Loads and shows the request settings. Its text comes from
 * `admin.settings.requests`, which the forms and dialogs also get through
 * `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: the closed days table's state.
 */
async function RequestSettings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('admin.settings.requests');
  const actor = await requireGlobalPermission('staff:manage');
  const requested = parseTableState(SLA_CLOSED_DAYS_TABLE, await searchParams);
  const [settings, types, tags, slas, hours, days, time] = await Promise.all([
    getStaffSettings(appContext, actor),
    listRequestTypes(appContext, actor),
    listTags(appContext, actor),
    listSlas(appContext, actor),
    getBusinessHours(appContext, actor),
    listClosedDays(appContext, actor, requested),
    getHoursSettings(appContext, actor),
  ]);
  const url = createPageUrl('/admin/settings/requests', {}, await getTranslations('tables'));
  return (
    <ClientMessages namespaces={['admin.settings.requests', 'slas']}>
      <Card title={t('requestNumbers.title')} description={t('requestNumbers.description')}>
        <RequestPrefixForm prefix={settings.requestPrefix} />
      </Card>

      <RequestTypesCard types={types} timeOn={time.enabled} />

      <TagsCard tags={tags} />

      <SlasCard
        slas={slas}
        types={types.map(({ key, name, archived }) => ({ key, name, archived }))}
      />

      <Card
        id="business-hours"
        title={t('businessHours.title')}
        description={t('businessHours.description', { zone: hours.timeZone })}
      >
        <BusinessHoursForm hours={hours} />
      </Card>

      <ClosedDaysCard
        days={days}
        table={url.table(SLA_CLOSED_DAYS_TABLE, { ...requested, page: days.page })}
      />

      <Card id="hours" title={t('time.title')} description={t('time.description')}>
        <HoursSettingsForm
          enabled={time.enabled}
          rounding={time.rounding}
          lowMinutes={time.lowMinutes}
          emails={time.emails}
        />
      </Card>
    </ClientMessages>
  );
}

/**
 * The Requests tab of Settings.
 */
export default function RequestSettingsPage({
  searchParams,
}: PageProps<'/admin/settings/requests'>) {
  return (
    <Suspense fallback={<PageSkeleton header={false} />}>
      <RequestSettings searchParams={searchParams} />
    </Suspense>
  );
}
