/**
 * @file The Requests tab of Settings, served at `/admin/settings/requests`:
 * the prefix request numbers are shown with, the type of requests raised by
 * email (decision 0075), the request types companies pick from, the tags the
 * staff put on requests (decision 0073), the custom fields asked and kept on
 * every request (decision 0078), the shared
 * replies the staff put into their texts (decision 0074), SLAs (decision
 * 0061) with the business hours and closed days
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
import { SHARED_REPLIES_TABLE, SLA_CLOSED_DAYS_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getHoursSettings } from '@/server/hours';
import { globalPermissionMetadata } from '@/server/page-metadata';
import { getStaffSettings } from '@/server/people/staff';
import {
  emailRequestType,
  getRatingsEnabled,
  listRequestFields,
  listRequestTypes,
  listSharedSavedReplies,
  listTags,
} from '@/server/requests';
import { getBusinessHours, listClosedDays, listSlas } from '@/server/slas';

import SavedRepliesCard from '../../../_requests/saved-replies-card';
import BusinessHoursForm from './business-hours-form';
import ClosedDaysCard from './closed-days-card';
import EmailRequestTypeForm from './email-request-type-form';
import FieldsCard from './fields-card';
import HoursSettingsForm from './hours-settings-form';
import RatingsSettingsForm from './ratings-settings-form';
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
 * @param props.searchParams - Query parameters: the state of the shared replies' and the closed
 *   days' tables.
 */
async function RequestSettings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('admin.settings.requests');
  const actor = await requireGlobalPermission('staff:manage');
  const query = await searchParams;
  const requested = parseTableState(SLA_CLOSED_DAYS_TABLE, query);
  const repliesRequested = parseTableState(SHARED_REPLIES_TABLE, query);
  const [settings, types, emailType, tags, fields, replies, slas, hours, days, time, ratingsOn] =
    await Promise.all([
      getStaffSettings(appContext, actor),
      listRequestTypes(appContext, actor),
      emailRequestType(appContext.db),
      listTags(appContext, actor),
      listRequestFields(appContext, actor),
      listSharedSavedReplies(appContext, actor, repliesRequested),
      listSlas(appContext, actor),
      getBusinessHours(appContext, actor),
      listClosedDays(appContext, actor, requested),
      getHoursSettings(appContext, actor),
      getRatingsEnabled(appContext, actor),
    ]);
  const url = createPageUrl('/admin/settings/requests', {}, await getTranslations('tables'));
  return (
    <ClientMessages namespaces={['admin.settings.requests', 'slas', 'requests.savedReplies']}>
      <Card title={t('requestNumbers.title')} description={t('requestNumbers.description')}>
        <RequestPrefixForm prefix={settings.requestPrefix} />
      </Card>

      <Card
        id="email-requests"
        title={t('emailRequests.title')}
        description={t('emailRequests.description')}
      >
        <EmailRequestTypeForm
          type={emailType}
          types={types
            .filter(({ archived }) => !archived)
            .map(({ key, name }) => ({ value: key, label: name }))}
        />
      </Card>

      <RequestTypesCard types={types} timeOn={time.enabled} />

      <TagsCard tags={tags} />

      <FieldsCard fields={fields} />

      <SavedRepliesCard
        shared
        replies={replies}
        table={url.table(SHARED_REPLIES_TABLE, { ...repliesRequested, page: replies.page })}
      />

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

      <Card id="ratings" title={t('ratings.title')} description={t('ratings.description')}>
        <RatingsSettingsForm enabled={ratingsOn} />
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
