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

import Card from '@/components/ui/card';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import { PageSkeleton } from '@/components/ui/skeleton';
import TextField from '@/components/ui/text-field';
import { hoursAndMinutes } from '@/lib/calendar';
import ClientMessages from '@/lib/i18n/client-messages';
import { REQUEST_PREFIX_MAX_LENGTH } from '@/lib/input-rules';
import { formatRequestNumber } from '@/lib/requests';
import type { SearchParams } from '@/lib/search-params';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { SHARED_REPLIES_TABLE } from '@/lib/tables/tables';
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

import SavedRepliesCard from '../../../_requests/saved-replies-card';
import AttachmentSettingsCard from '../attachments/attachments-card';
import {
  saveEmailRequestTypeAction,
  saveRequestPrefixAction,
  setRatingsEnabledAction,
} from './actions';
import FieldsCard from './fields-card';
import HoursSettingsDialog from './hours-settings-dialog';
import RequestTypesCard from './request-types-card';
import TagsCard from './tags-card';

/** The number of the example request, as on the sign-in pages. */
const EXAMPLE_NUMBER = 142;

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
  const t = await getTranslations('admin.settings.requests');
  const tDuration = await getTranslations('common.duration');
  const actor = await requireGlobalPermission('staff:manage');
  const requested = parseTableState(SHARED_REPLIES_TABLE, await searchParams);
  const [settings, types, emailType, tags, fields, replies, time, ratingsOn] = await Promise.all([
    getStaffSettings(appContext, actor),
    listRequestTypes(appContext, actor),
    emailRequestType(appContext.db),
    listTags(appContext, actor),
    listRequestFields(appContext, actor),
    listSharedSavedReplies(appContext, actor, requested),
    getHoursSettings(appContext, actor),
    getRatingsEnabled(appContext, actor),
  ]);
  const activeTypes = types.filter(({ archived }) => !archived);
  const example = t('requestNumbers.example', {
    example: formatRequestNumber(settings.requestPrefix, EXAMPLE_NUMBER),
  });
  const url = createPageUrl('/admin/settings/requests', {}, await getTranslations('tables'));
  return (
    <ClientMessages namespaces={['admin.settings.requests', 'requests.savedReplies']}>
      <Card
        id="request-basics"
        title={t('basics.title')}
        description={t('basics.description')}
        flush
      >
        <SettingList>
          <SettingRow
            name={t('requestNumbers.title')}
            value={settings.requestPrefix}
            note={example}
          >
            <SettingDialog
              name={t('requestNumbers.title')}
              description={t('requestNumbers.description')}
              action={saveRequestPrefixAction}
              saveLabel={t('requestNumbers.save')}
            >
              <TextField
                label={t('requestNumbers.label')}
                name="prefix"
                maxLength={REQUEST_PREFIX_MAX_LENGTH}
                defaultValue={settings.requestPrefix}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                description={example}
                className="max-w-40 uppercase"
                required
              />
            </SettingDialog>
          </SettingRow>
          <SettingRow
            name={t('emailRequests.title')}
            value={
              activeTypes.find(({ key }) => key === emailType)?.name ?? t('emailRequests.none')
            }
          >
            <SettingDialog
              name={t('emailRequests.title')}
              description={t('emailRequests.description')}
              action={saveEmailRequestTypeAction}
              saveLabel={t('emailRequests.save')}
            >
              <SelectField
                label={t('emailRequests.label')}
                name="type"
                options={activeTypes.map(({ key, name }) => ({ value: key, label: name }))}
                defaultValue={emailType ?? undefined}
              />
            </SettingDialog>
          </SettingRow>
          <SettingRow
            name={t('time.title')}
            value={<OnOffBadge on={time.enabled} />}
            note={
              time.enabled &&
              t('time.summary', {
                rounding: time.rounding,
                low: tDuration('text', hoursAndMinutes(time.lowMinutes)),
              })
            }
          >
            <HoursSettingsDialog
              enabled={time.enabled}
              rounding={time.rounding}
              lowMinutes={time.lowMinutes}
              emails={time.emails}
            />
          </SettingRow>
          <SettingRow
            name={t('ratings.title')}
            value={<OnOffBadge on={ratingsOn} />}
            note={t('ratings.description')}
          >
            <SettingSwitch
              name={t('ratings.title')}
              on={ratingsOn}
              action={setRatingsEnabledAction}
              turnOff={{
                title: t('ratings.turnOffTitle'),
                description: t('ratings.turnOffDescription'),
              }}
            />
          </SettingRow>
        </SettingList>
      </Card>{' '}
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
