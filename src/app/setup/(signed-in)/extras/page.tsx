/**
 * @file The guided setup's seventh step, served at `/setup/extras`: the lists and
 * connections of Settings' Requests, SLAs and Integrations tabs, a card per
 * tab and a row per list, with what's in it and Settings' own dialog to add
 * one. It can be skipped.
 */
import { getLocale, getTranslations } from 'next-intl/server';
import { type ReactNode, Suspense } from 'react';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Card from '@/components/ui/card';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import { PageSkeleton } from '@/components/ui/skeleton';
import ClientMessages from '@/lib/i18n/client-messages';
import { REQUEST_PRIORITIES } from '@/lib/requests';
import { setupPath } from '@/lib/setup';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import type { Actor } from '@/server/actor';
import { getApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getHoursSettings } from '@/server/hours';
import { listApps } from '@/server/oauth';
import { globalPermissionMetadata } from '@/server/page-metadata';
import {
  listRequestFields,
  listRequestTypes,
  listSharedSavedReplies,
  listTags,
} from '@/server/requests';
import { isSetupStepSet } from '@/server/setup';
import { getBusinessHours, listClosedDays, listSlas } from '@/server/slas';
import { listWebhookEvents, listWebhooks } from '@/server/webhooks';

import AddAppDialog from '../../../(app)/_apps/add-app-dialog';
import SavedReplyDialog from '../../../(app)/_requests/saved-reply-dialog';
import ApiRow from '../../../(app)/admin/settings/api/api-row';
import FieldDialog from '../../../(app)/admin/settings/requests/field-dialog';
import RequestTypeDialog from '../../../(app)/admin/settings/requests/request-type-dialog';
import TagDialog from '../../../(app)/admin/settings/requests/tag-dialog';
import AddClosedDayDialog from '../../../(app)/admin/settings/slas/add-closed-day-dialog';
import BusinessHoursRow from '../../../(app)/admin/settings/slas/business-hours-row';
import SlaDialog from '../../../(app)/admin/settings/slas/sla-dialog';
import AddWebhookDialog from '../../../(app)/admin/settings/webhooks/add-webhook-dialog';
import SetupStepHeader from '../../setup-step-header';
import namesSummary from '../names-summary';
import PassStepForm from '../pass-step-form';

/**
 * Page metadata: the step's name for a staff Admin, the 404 page's title for
 * everyone else.
 */
// i18n-check t('setup.steps.extras.pageTitle')
export const generateMetadata = globalPermissionMetadata(
  'staff:manage',
  'setup.steps.extras.pageTitle',
);

/** Something a list holds. */
interface Listed {
  /** Its name. */
  name: string;
  /** Whether it's archived, so it isn't named. */
  archived?: boolean;
}

/**
 * A list's row: the names in it, or that there are none yet, and the button
 * that adds one.
 *
 * @param props - Component props.
 * @param props.name - What the list is called.
 * @param props.items - What's in it; the first page is enough of a long list.
 * @param props.total - How many there are, when `items` is a page of them.
 * @param props.children - The button that adds one.
 */
async function ListRow({
  name,
  items,
  total = undefined,
  children,
}: {
  name: string;
  items: readonly Listed[];
  total?: number;
  children: ReactNode;
}) {
  const [t, locale] = await Promise.all([getTranslations('setup.extras'), getLocale()]);
  const names = items.filter(({ archived = false }) => !archived).map((item) => item.name);
  return (
    <SettingRow
      name={name}
      value={
        namesSummary(names, locale, (list) => t('more', list), total) ?? (
          <span className="text-muted-foreground">{t('none')}</span>
        )
      }
    >
      {children}
    </SettingRow>
  );
}

/**
 * The lists of Settings' Requests tab.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin.
 */
async function RequestLists({ actor }: { actor: Actor }) {
  const [t, tCard, tTabs, tRequests, tReplies] = await Promise.all([
    getTranslations('admin.settings.requests'),
    getTranslations('setup.extras'),
    getTranslations('admin.settings.tabs'),
    getTranslations('requests'),
    getTranslations('requests.savedReplies'),
  ]);
  const [types, fields, tags, replies, time] = await Promise.all([
    listRequestTypes(appContext, actor),
    listRequestFields(appContext, actor),
    listTags(appContext, actor),
    listSharedSavedReplies(appContext, actor),
    getHoursSettings(appContext, actor),
  ]);
  return (
    <ClientMessages namespaces={['admin.settings.requests', 'requests.savedReplies']}>
      <Card
        id="setup-request-lists"
        title={tTabs('requests')}
        description={tCard('requests')}
        flush
      >
        <SettingList>
          <ListRow name={t('requestTypes.title')} items={types}>
            <RequestTypeDialog
              priorities={REQUEST_PRIORITIES.map((value) => ({
                value,
                label: tRequests('priority', { priority: value }),
              }))}
              timeOn={time.enabled}
            />
          </ListRow>
          <ListRow name={t('fields.title')} items={fields}>
            <FieldDialog />
          </ListRow>
          <ListRow name={t('tags.title')} items={tags}>
            <TagDialog />
          </ListRow>
          <ListRow
            name={tReplies('cardTitle', { kind: 'shared' })}
            items={replies.items.map(({ title }) => ({ name: title }))}
            total={replies.total}
          >
            <SavedReplyDialog shared />
          </ListRow>
        </SettingList>
      </Card>
    </ClientMessages>
  );
}

/**
 * The SLAs and the time they're counted in, from Settings' SLAs tab.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin.
 */
async function SlaLists({ actor }: { actor: Actor }) {
  const [t, tCard, tTabs] = await Promise.all([
    getTranslations('admin.settings.slas'),
    getTranslations('setup.extras'),
    getTranslations('admin.settings.tabs'),
  ]);
  const [slas, types, hours, closedDays] = await Promise.all([
    listSlas(appContext, actor),
    listRequestTypes(appContext, actor),
    getBusinessHours(appContext, actor),
    listClosedDays(appContext, actor),
  ]);
  return (
    <ClientMessages namespaces={['admin.settings.slas', 'slas']}>
      <Card id="setup-slas" title={tTabs('slas')} description={tCard('slas')} flush>
        <SettingList>
          <ListRow name={t('list.title')} items={slas}>
            <SlaDialog types={types.map(({ key, name, archived }) => ({ key, name, archived }))} />
          </ListRow>
          <BusinessHoursRow hours={hours} timeZone={hours.timeZone} />
          <ListRow name={t('closedDays.title')} items={closedDays.items} total={closedDays.total}>
            <AddClosedDayDialog />
          </ListRow>
        </SettingList>
      </Card>
    </ClientMessages>
  );
}

/**
 * The webhooks, the apps and the API, from Settings' Integrations tab. Adding
 * a webhook or an app needs a recent second step, which comes back to this
 * card.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin.
 */
async function Integrations({ actor }: { actor: Actor }) {
  const [t, tApps, tCard, tTabs] = await Promise.all([
    getTranslations('admin.settings'),
    getTranslations('apps'),
    getTranslations('setup.extras'),
    getTranslations('admin.settings.tabs'),
  ]);
  const [webhooks, types, events, apps, apiOn] = await Promise.all([
    listWebhooks(appContext, actor),
    listRequestTypes(appContext, actor),
    listWebhookEvents(appContext, actor),
    listApps(appContext, actor),
    getApiEnabled(appContext, actor),
  ]);
  return (
    <ClientMessages namespaces={['admin.settings.webhooks', 'apps']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={setupPath('extras')}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <Card
          id="setup-integrations"
          title={tTabs('integrations')}
          description={tCard('integrations')}
          flush
        >
          <SettingList>
            <ListRow name={t('webhooks.card.title')} items={webhooks}>
              <AddWebhookDialog
                types={types.map(({ key, name, archived }) => ({ key, name, archived }))}
                events={events}
              />
            </ListRow>
            <ListRow name={tApps('card.title')} items={apps}>
              <AddAppDialog company={null} />
            </ListRow>
            <ApiRow on={apiOn} name={t('api.title')} note={t('api.description')} />
          </SettingList>
        </Card>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}

/** Shows the three cards. */
async function ExtrasStep() {
  const actor = await requireGlobalPermission('staff:manage');
  const isSet = await isSetupStepSet(appContext, actor, 'extras');
  return (
    <>
      <SetupStepHeader step="extras" />
      <RequestLists actor={actor} />
      <SlaLists actor={actor} />
      <Integrations actor={actor} />
      <PassStepForm step="extras" isSet={isSet} />
    </>
  );
}

/** The seventh step's page. The cards bring their dialogs' text. */
export default function SetupExtrasPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ClientMessages namespaces={['setup.actions']}>
        <ExtrasStep />
      </ClientMessages>
    </Suspense>
  );
}
