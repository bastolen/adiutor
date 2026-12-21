/**
 * @file The Attachments card of Settings' Requests tab (decision 0044),
 * with a row each for whether people can attach files, the largest file
 * anyone may attach, and where attached files are kept. Each is chosen here
 * unless the server's environment chooses it, which the row then only
 * shows. Only choosing a storage tries it and needs a recent confirmation.
 * Staff Admins only (`staff:manage`).
 */
import { getTranslations } from 'next-intl/server';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import Card from '@/components/ui/card';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow, { SettingList } from '@/components/ui/setting-row';
import SettingSwitch, { OnOffBadge } from '@/components/ui/setting-switch';
import TextField from '@/components/ui/text-field';
import ClientMessages from '@/lib/i18n/client-messages';
import { confirmationWindow } from '@/lib/sign-in/confirm-url';
import appContext from '@/server/app-context';
import { requireGlobalPermission } from '@/server/authz';
import { getAttachmentSettings } from '@/server/storage';

import { saveAttachingAction, saveLargestFileAction } from './actions';
import StorageRow from './storage-row';

/** The tab's address, which the step-up page comes back to. */
const PATH = '/admin/settings/requests';

/** The card's anchor on the Settings tab. */
const CARD_ID = 'attachments';

/**
 * Loads and shows the attachment settings. Their text comes from
 * `admin.settings.attachments`, which the dialogs also get through
 * `ClientMessages`.
 *
 * @param props - Component props.
 * @param props.id - The card's section ID, to come back to after confirming; `attachments` by default.
 * @param props.returnTo - The page to come back to after confirming; the Requests tab by default.
 */
export default async function AttachmentSettingsCard({
  id = CARD_ID,
  returnTo = PATH,
}: {
  id?: string;
  returnTo?: string;
}) {
  const t = await getTranslations('admin.settings.attachments');
  const tCommon = await getTranslations('common');
  const actor = await requireGlobalPermission('staff:manage');
  const settings = await getAttachmentSettings(appContext, actor);
  const { enabled, maxFileMb } = settings;
  const on = enabled.value && !enabled.offByEnvironment;
  // Turning it off stays possible without a storage, so a switch left on can always go off.
  const locked = enabled.offByEnvironment || (!enabled.storageChosen && !enabled.value);
  let attachingNote = t('attaching.description');
  if (enabled.offByEnvironment) {
    attachingNote = tCommon('setByEnvironment', { variable: 'ATTACHMENTS_STORAGE' });
  } else if (!enabled.storageChosen) {
    attachingNote = t('attaching.storageFirst');
  }
  return (
    <ClientMessages namespaces={['admin.settings.attachments']}>
      <RecentConfirmationProvider
        required={actor.canConfirmSessions}
        returnTo={returnTo}
        {...confirmationWindow(actor.mfaConfirmedUntil)}
      >
        <Card id={id} title={t('title')} description={t('description')} flush>
          <SettingList>
            <SettingRow
              name={t('attaching.title')}
              value={<OnOffBadge on={on} />}
              note={attachingNote}
            >
              {!locked && (
                <SettingSwitch
                  name={t('attaching.title')}
                  on={on}
                  action={saveAttachingAction}
                  turnOff={{
                    title: t('attaching.turnOffTitle'),
                    description: t('attaching.turnOffDescription'),
                  }}
                />
              )}
            </SettingRow>
            <SettingRow
              name={t('largestFile.title')}
              value={t('largestFile.value', { size: maxFileMb.value })}
              note={
                maxFileMb.fromEnvironment &&
                tCommon('setByEnvironment', { variable: 'ATTACHMENTS_MAX_FILE_MB' })
              }
            >
              {!maxFileMb.fromEnvironment && (
                <SettingDialog
                  name={t('largestFile.title')}
                  description={t('largestFile.description')}
                  action={saveLargestFileAction}
                  saveLabel={t('largestFile.save')}
                >
                  <TextField
                    label={t('largestFile.label')}
                    name="maxFileMb"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maxFileMb.ceiling}
                    autoComplete="off"
                    defaultValue={maxFileMb.value}
                    description={t('largestFile.hint', { ceiling: maxFileMb.ceiling })}
                    className="max-w-32"
                    required
                  />
                </SettingDialog>
              )}
            </SettingRow>
            <StorageRow
              storage={settings.storage}
              vercel={settings.vercel}
              setUp={settings.storageSetUp}
            />
          </SettingList>
        </Card>
      </RecentConfirmationProvider>
    </ClientMessages>
  );
}
