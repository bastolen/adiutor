/**
 * @file The Requests tab of Settings, served at `/admin/settings/requests`.
 * The Basics card has a row each for the prefix request numbers are shown
 * with, the type of requests raised by email (decision 0075), logged time
 * and reserved hours (decision 0066) and ratings (decision 0079), and the
 * Attachments card (`../attachments/`, decision 0044) those for the files on
 * requests; below them are the lists the staff keep: the request types companies pick from, the
 * custom fields asked and kept on every request (decision 0078), the tags
 * the staff put on requests (decision 0073) and the shared replies they put
 * into their texts (decision 0074). Platform Admins only (`staff:manage`).
 * The heading and tabs come from the Settings layout; decision 0083 says
 * what's a row and what's a list.
 */
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';

import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { SHARED_REPLIES_TABLE } from '@/lib/tables/tables';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getHoursSettings } from '@/server/hours';
import { globalPermissionMetadata } from '@/server/page-metadata';
import {
  listRequestFields,
  listRequestTypes,
  listSharedSavedReplies,
  listTags,
} from '@/server/requests';

import SavedRepliesCard from '../../../_requests/saved-replies-card';
import AttachmentSettingsCard from '../attachments/attachments-card';
import FieldsCard from './fields-card';
import RequestBasicsCard from './request-basics-card';
import RequestTypesCard from './request-types-card';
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
 * `admin.settings.requests`, which the dialogs also get through
 * `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.searchParams - Query parameters: the state of the shared replies' table.
 */
async function RequestSettings({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireGlobalPermission('staff:manage');
  const requested = parseTableState(SHARED_REPLIES_TABLE, await searchParams);
  const [types, tags, fields, replies, time] = await Promise.all([
    listRequestTypes(appContext, actor),
    listTags(appContext, actor),
    listRequestFields(appContext, actor),
    listSharedSavedReplies(appContext, actor, requested),
    getHoursSettings(appContext, actor),
  ]);
  const url = createPageUrl('/admin/settings/requests', {}, await getTranslations('tables'));
  return (
    <ClientMessages namespaces={['admin.settings.requests', 'requests.savedReplies']}>
      <RequestBasicsCard actor={actor} types={types} time={time} />
      {/* Checking an SFTP storage opens a connection to another server: the rest doesn't wait for it. */}
      <Suspense fallback={<PageSkeleton header={false} />}>
        <AttachmentSettingsCard />
      </Suspense>
      <RequestTypesCard types={types} timeOn={time.enabled} />
      <FieldsCard fields={fields} />
      <TagsCard tags={tags} />
      <SavedRepliesCard
        shared
        replies={replies}
        table={url.table(SHARED_REPLIES_TABLE, { ...requested, page: replies.page })}
      />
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
