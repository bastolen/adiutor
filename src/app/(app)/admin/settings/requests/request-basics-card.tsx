/**
 * @file The Basics card of Settings' Requests tab, also used by the guided
 * setup: a row each for the prefix request numbers are shown with, the type
 * of requests raised by email (decision 0075), logged time and reserved
 * hours (decision 0066) and ratings (decision 0079), with room for extra
 * rows after them. Staff Admins only (`staff:manage`, checked by the page).
 */
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import Card from '@/components/ui/card';
import SelectField from '@/components/ui/select-field';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import TextField from '@/components/ui/text-field';
import { hoursAndMinutes } from '@/lib/calendar';
import ClientMessages from '@/lib/i18n/client-messages';
import { REQUEST_PREFIX_MAX_LENGTH } from '@/lib/input-rules';
import { formatRequestNumber } from '@/lib/requests';
import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { getHoursSettings, type HoursSettings } from '@/server/hours';
import { getStaffSettings } from '@/server/people/staff';
import {
  emailRequestType,
  getRatingsEnabled,
  listRequestTypes,
  type RequestTypeView,
} from '@/server/requests';

import {
  saveEmailRequestTypeAction,
  saveRequestPrefixAction,
  setRatingsEnabledAction,
} from './actions';
import HoursSettingsDialog from './hours-settings-dialog';

/** The number of the example request, as on the sign-in pages. */
const EXAMPLE_NUMBER = 142;

/**
 * Loads and shows the card. Its text comes from `admin.settings.requests`,
 * which the dialogs also get through `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.actor - The staff Admin who reads it (`staff:manage`, checked by the page).
 * @param props.types - Every request type, when the page has them already; loaded otherwise.
 * @param props.time - The logged time and reserved hours settings, when the page has them already; loaded otherwise.
 * @param props.id - The card's section ID; `request-basics` by default.
 * @param props.title - The card's title; "Basics" by default.
 * @param props.children - Extra rows, shown after the last one.
 */
export default async function RequestBasicsCard({
  actor,
  types = undefined,
  time = undefined,
  id = 'request-basics',
  title = undefined,
  children = undefined,
}: {
  actor: Actor;
  types?: readonly RequestTypeView[];
  time?: HoursSettings;
  id?: string;
  title?: string;
  children?: ReactNode;
}) {
  const t = await getTranslations('admin.settings.requests');
  const tDuration = await getTranslations('common.duration');
  const [settings, allTypes, emailType, hours, ratingsOn] = await Promise.all([
    getStaffSettings(appContext, actor),
    types ?? listRequestTypes(appContext, actor),
    emailRequestType(appContext.db),
    time ?? getHoursSettings(appContext, actor),
    getRatingsEnabled(appContext, actor),
  ]);
  const activeTypes = allTypes.filter(({ archived }) => !archived);
  const example = t('requestNumbers.example', {
    example: formatRequestNumber(settings.requestPrefix, EXAMPLE_NUMBER),
  });
  return (
    <ClientMessages namespaces={['admin.settings.requests']}>
      <Card id={id} title={title ?? t('basics.title')} description={t('basics.description')} flush>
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
            value={<OnOffBadge on={hours.enabled} />}
            note={
              hours.enabled &&
              t('time.summary', {
                rounding: hours.rounding,
                low: tDuration('text', hoursAndMinutes(hours.lowMinutes)),
              })
            }
          >
            <HoursSettingsDialog
              enabled={hours.enabled}
              rounding={hours.rounding}
              lowMinutes={hours.lowMinutes}
              emails={hours.emails}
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
          {children}
        </SettingList>
      </Card>
    </ClientMessages>
  );
}
