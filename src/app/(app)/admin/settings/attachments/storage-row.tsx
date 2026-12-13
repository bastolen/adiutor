/**
 * @file The "Where files are kept" row of Settings' Attachments card
 * (decision 0044): the storage, and the dialog that chooses it (a select of
 * the drivers, then the chosen driver's fields), or, while the server's
 * environment chooses it (`ATTACHMENTS_STORAGE`), the dialog that shows it.
 * Its text comes from `admin.settings.attachments.storage` (through
 * `ClientMessages`).
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import Alert from '@/components/ui/alert';
import CheckboxField from '@/components/ui/checkbox-field';
import RowAction from '@/components/ui/row-action';
import SelectField from '@/components/ui/select-field';
import useSetByEnvironment from '@/components/ui/set-by-environment';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow from '@/components/ui/setting-row';
import SettingView from '@/components/ui/setting-view';
import TextField from '@/components/ui/text-field';
import TextAreaField from '@/components/ui/textarea-field';
import {
  DEFAULT_SFTP_PORT,
  PRIVATE_KEY_MAX_LENGTH,
  STORAGE_DRIVERS,
  STORAGE_FIELD_MAX_LENGTH,
  type StorageDriver,
  type StorageView,
} from '@/lib/storage';

import { saveStorageAction, setUpStorageAction } from './actions';
import StorageDetails from './storage-details';

/** What every text field of the form shares: not the user's own data, and never spell-checked. */
const TEXT = {
  autoComplete: 'off',
  spellCheck: false,
  maxLength: STORAGE_FIELD_MAX_LENGTH,
} as const;

/**
 * What every secret field shares: hidden as it's typed, and never filled
 * with the user's own password.
 */
const SECRET = {
  type: 'password',
  autoComplete: 'new-password',
  maxLength: STORAGE_FIELD_MAX_LENGTH,
} as const;

/**
 * The fields of a folder on this server.
 *
 * @param props - Field props.
 * @param props.saved - The saved storage, when it's a folder too.
 */
function LocalFields({ saved }: { saved: Extract<StorageView, { driver: 'local' }> | null }) {
  const t = useTranslations('admin.settings.attachments.storage');
  return (
    <TextField
      {...TEXT}
      label={t('dir')}
      name="dir"
      defaultValue={saved?.dir}
      placeholder={t('dirPlaceholder')}
      description={t('localDirHint')}
      required
    />
  );
}

/**
 * The fields of an S3-compatible bucket. The secret key starts empty: a
 * saved one is never sent to the browser.
 *
 * @param props - Field props.
 * @param props.saved - The saved storage, when it's a bucket too.
 */
function BucketFields({ saved }: { saved: Extract<StorageView, { driver: 's3' }> | null }) {
  const t = useTranslations('admin.settings.attachments.storage');
  return (
    <>
      <TextField
        {...TEXT}
        label={t('endpoint')}
        name="endpoint"
        type="url"
        defaultValue={saved?.endpoint}
        placeholder={t('endpointPlaceholder')}
        description={t('endpointHint')}
        required
      />
      <TextField
        {...TEXT}
        label={t('region')}
        name="region"
        defaultValue={saved?.region}
        description={t('regionHint')}
      />
      <TextField
        {...TEXT}
        label={t('bucket')}
        name="bucket"
        defaultValue={saved?.bucket}
        required
      />
      <TextField
        {...TEXT}
        label={t('accessKeyId')}
        name="accessKeyId"
        defaultValue={saved?.accessKeyId}
        required
      />
      <TextField
        {...SECRET}
        label={t('secretAccessKey')}
        name="secretAccessKey"
        description={saved ? t('s3SecretSaved') : undefined}
        required={!saved}
      />
      <CheckboxField
        label={t('forcePathStyle')}
        name="forcePathStyle"
        defaultChecked={saved?.forcePathStyle}
        description={t('forcePathStyleHint')}
      />
    </>
  );
}

/**
 * The fields of a folder over SFTP. The password and the private key start
 * empty: a saved one is never sent to the browser.
 *
 * @param props - Field props.
 * @param props.saved - The saved storage, when it's an SFTP server too.
 */
function SftpFields({ saved }: { saved: Extract<StorageView, { driver: 'sftp' }> | null }) {
  const t = useTranslations('admin.settings.attachments.storage');
  let savedSecret: string | undefined;
  if (saved) {
    savedSecret =
      saved.signsInWith === 'key' ? t('sftpSecretSaved.key') : t('sftpSecretSaved.password');
  }
  return (
    <>
      <TextField {...TEXT} label={t('host')} name="host" defaultValue={saved?.host} required />
      <TextField
        label={t('port')}
        name="port"
        type="number"
        inputMode="numeric"
        min={1}
        max={65535}
        autoComplete="off"
        defaultValue={saved?.port ?? DEFAULT_SFTP_PORT}
        className="max-w-32"
        required
      />
      <TextField
        {...TEXT}
        label={t('username')}
        name="username"
        defaultValue={saved?.username}
        required
      />
      <TextField {...SECRET} label={t('password')} name="password" description={savedSecret} />
      <TextAreaField
        label={t('privateKey')}
        name="privateKey"
        rows={4}
        autoComplete="off"
        spellCheck={false}
        maxLength={PRIVATE_KEY_MAX_LENGTH}
        description={t('privateKeyHint')}
        className="font-mono"
      />
      <TextField
        {...TEXT}
        label={t('hostKey')}
        name="hostKey"
        defaultValue={saved?.hostKey}
        placeholder={t('hostKeyPlaceholder')}
        description={t('hostKeyHint')}
        className="font-mono"
        required
      />
      <TextField
        {...TEXT}
        label={t('dir')}
        name="dir"
        defaultValue={saved?.dir}
        description={t('sftpDirHint')}
        required
      />
    </>
  );
}

/**
 * The drivers to choose from (a folder on this server only off Vercel),
 * then the chosen one's fields, starting from the saved storage when it's
 * the same driver.
 *
 * @param props - Field props.
 * @param props.current - The saved storage, without its secrets, or `null`.
 * @param props.vercel - Whether Adiutor runs on Vercel.
 */
function StorageFields({ current, vercel }: { current: StorageView | null; vercel: boolean }) {
  const t = useTranslations('admin.settings.attachments.storage');
  const [driver, setDriver] = useState<StorageDriver | ''>(current?.driver ?? '');
  const labels: Record<StorageDriver, string> = {
    local: t('drivers.local'),
    s3: t('drivers.s3'),
    sftp: t('drivers.sftp'),
  };
  const hints: Record<StorageDriver, string> = {
    local: t('driverHints.local'),
    s3: t('driverHints.s3'),
    sftp: t('driverHints.sftp'),
  };
  const drivers = STORAGE_DRIVERS.filter((option) => !(vercel && option === 'local'));

  return (
    <>
      <SelectField
        label={t('driver')}
        name="driver"
        value={driver}
        onValueChange={(value) => setDriver(value as StorageDriver)}
        placeholder={t('choose')}
        options={drivers.map((option) => ({
          value: option,
          label: labels[option],
          description: hints[option],
        }))}
      />
      {driver === 'local' && <LocalFields saved={current?.driver === 'local' ? current : null} />}
      {driver === 's3' && <BucketFields saved={current?.driver === 's3' ? current : null} />}
      {driver === 'sftp' && <SftpFields saved={current?.driver === 'sftp' ? current : null} />}
    </>
  );
}

/**
 * Where a storage keeps the files, in one line.
 *
 * @param view - The storage.
 * @returns The folder, the bucket and its service, or the server and its folder.
 */
function placeOf(view: StorageView): string {
  switch (view.driver) {
    case 'local':
      return view.dir;
    case 's3':
      return `${view.bucket} (${view.endpoint})`;
    default:
      return `${view.host}:${view.dir}`;
  }
}

/** Props for {@link StorageRow}. */
interface StorageRowProps {
  /**
   * The storage Settings chose, `null` while there's none, or the
   * environment's, `null` when it turned attachments off.
   */
  storage: { source: 'settings' | 'environment'; view: StorageView | null };
  /** Whether Adiutor runs on Vercel. */
  vercel: boolean;
  /**
   * Whether the storage is set up as Adiutor's; `null` when that couldn't be
   * told, or there's none. A folder that isn't (local disk or SFTP without
   * its marker: the volume isn't mounted, or nobody set it up yet) says so.
   */
  setUp: boolean | null;
}

/**
 * The row. Saving tries the storage first and needs a recent confirmation,
 * which the button asks for before its dialog opens. A folder that isn't
 * set up as Adiutor's is set up by testing and saving it again, or, when
 * the environment chose it, with **Set up this folder**, which asks first.
 */
export default function StorageRow({ storage, vercel, setUp }: StorageRowProps) {
  const t = useTranslations('admin.settings.attachments.storage');
  const tCommon = useTranslations('common');
  const setByEnvironment = useSetByEnvironment();
  const { source, view } = storage;
  if (source === 'environment' && view === null) {
    return <SettingRow name={t('title')} value={t('offInEnvironment')} />;
  }
  const driverNames: Record<StorageDriver, string> = {
    local: t('drivers.local'),
    s3: t('drivers.s3'),
    sftp: t('drivers.sftp'),
  };
  const value = view === null ? tCommon('notSetUp') : driverNames[view.driver];
  const note = view === null ? t('none') : placeOf(view);
  if (source === 'environment' && view !== null) {
    const reason = setByEnvironment('ATTACHMENTS_STORAGE');
    return (
      <SettingRow
        name={t('title')}
        value={value}
        note={
          <div className="flex flex-col gap-2">
            <p>{note}</p>
            <p>{reason}</p>
            {setUp === false && <Alert tone="info">{t('notSetUp')}</Alert>}
          </div>
        }
      >
        {setUp === false && (
          <RowAction
            action={setUpStorageAction}
            label={t('setUp')}
            confirm={{
              title: t('setUpTitle'),
              description: t('setUpDescription'),
              confirmLabel: t('setUpConfirm'),
            }}
            confirmFirst
          />
        )}
        <SettingView name={t('title')} description={reason}>
          <StorageDetails view={view} />
        </SettingView>
      </SettingRow>
    );
  }
  return (
    <SettingRow
      name={t('title')}
      value={value}
      note={
        <div className="flex flex-col gap-2">
          <p>{note}</p>
          {view !== null && setUp === false && <Alert tone="info">{t('notSetUpSettings')}</Alert>}
        </div>
      }
    >
      <SettingDialog
        name={t('title')}
        description={t('description')}
        action={saveStorageAction}
        saveLabel={t('save')}
        setUp={view === null}
        confirmFirst
      >
        <StorageFields current={view} vercel={vercel} />
      </SettingDialog>
    </SettingRow>
  );
}
