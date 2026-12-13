/**
 * @file The Incoming mail row of Settings' Email card (decision 0072): the
 * mailbox emailed replies are read from, with the dialog that sets it up and
 * Turn off, or, while the server's environment chooses the mailbox
 * (`IMAP_URL`), the dialog that shows it. Its text comes from
 * `admin.settings.email.incoming`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import RowAction from '@/components/ui/row-action';
import SelectField from '@/components/ui/select-field';
import useSetByEnvironment from '@/components/ui/set-by-environment';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow from '@/components/ui/setting-row';
import SettingView from '@/components/ui/setting-view';
import TextField from '@/components/ui/text-field';
import {
  IMAP_FIELD_MAX_LENGTH,
  IMAP_SECURITIES,
  type ImapSecurity,
  type ImapView,
} from '@/lib/incoming-mail';

import { saveIncomingMailAction, turnOffIncomingMailAction } from './incoming-mail-actions';
import IncomingMailDetails from './incoming-mail-details';

/** What every text field of the form shares: not the user's own data, and never spell-checked. */
const TEXT = {
  autoComplete: 'off',
  spellCheck: false,
  maxLength: IMAP_FIELD_MAX_LENGTH,
} as const;

/**
 * The fields, starting from the saved mailbox. The password is never
 * shown: a saved one is kept while its field is left empty and the server,
 * port, security and username stay the same.
 *
 * @param props - Field props.
 * @param props.current - The saved mailbox, without its password, or `null`.
 */
function IncomingMailFields({ current }: { current: ImapView | null }) {
  const t = useTranslations('admin.settings.email.incoming');
  const [security, setSecurity] = useState<ImapSecurity>(current?.security ?? 'tls');
  return (
    <>
      <p className="text-sm text-muted-foreground">{t('mailboxOnly')}</p>
      <TextField
        {...TEXT}
        label={t('host')}
        name="host"
        defaultValue={current?.host}
        description={t('hostHint')}
        required
      />
      <SelectField
        label={t('security')}
        name="security"
        value={security}
        onValueChange={(value) => setSecurity(value as ImapSecurity)}
        options={IMAP_SECURITIES.map((option) => ({
          value: option,
          label: t(`securities.${option}`),
          description: t(`securityHints.${option}`),
        }))}
      />
      <TextField
        label={t('port')}
        name="port"
        type="number"
        inputMode="numeric"
        min={1}
        max={65535}
        autoComplete="off"
        defaultValue={current?.port}
        description={t('portHint')}
        className="max-w-32"
      />
      <TextField
        {...TEXT}
        label={t('username')}
        name="username"
        defaultValue={current?.username}
        description={t('usernameHint')}
        required
      />
      <TextField
        label={t('password')}
        name="password"
        type="password"
        autoComplete="new-password"
        maxLength={IMAP_FIELD_MAX_LENGTH}
        description={current?.hasPassword ? t('passwordSaved') : undefined}
        required={!current?.hasPassword}
      />
      <TextField
        {...TEXT}
        label={t('replyAddress')}
        name="replyAddress"
        type="email"
        defaultValue={current?.replyAddress}
        description={t('replyAddressHint')}
        required
      />
      <p className="text-sm text-muted-foreground">{t('whoIsTold')}</p>
    </>
  );
}

/** Props for {@link IncomingMailRow}. */
interface IncomingMailRowProps {
  /** The mailbox Settings chose, or the environment's, which is `null` when its URL can't be read. */
  mailbox: { source: 'settings' | 'environment'; view: ImapView | null };
}

/**
 * The row. Saving tries the mailbox first (a login that also creates the
 * folder mails move to) and needs a recent confirmation, which the button
 * asks for before its dialog opens. Turning it off doesn't: it takes away a
 * way in.
 */
export default function IncomingMailRow({ mailbox }: IncomingMailRowProps) {
  const t = useTranslations('admin.settings.email.incoming');
  const tCommon = useTranslations('common');
  const setByEnvironment = useSetByEnvironment();
  const { view } = mailbox;
  if (mailbox.source === 'environment') {
    return view === null ? (
      <SettingRow name={t('title')} value={t('unreadable')} note={setByEnvironment('IMAP_URL')} />
    ) : (
      <SettingRow name={t('title')} value={view.host} note={setByEnvironment('IMAP_URL')}>
        <SettingView name={t('title')} description={setByEnvironment('IMAP_URL')}>
          <IncomingMailDetails view={view} />
        </SettingView>
      </SettingRow>
    );
  }
  return (
    <SettingRow
      name={t('title')}
      value={view?.host ?? tCommon('notSetUp')}
      note={view ? t('repliesTo', { address: view.replyAddress }) : t('none')}
    >
      <SettingDialog
        name={t('title')}
        description={t('description')}
        action={saveIncomingMailAction}
        saveLabel={t('save')}
        setUp={view === null}
        confirmFirst
      >
        <IncomingMailFields current={view} />
      </SettingDialog>
      {view !== null && (
        <RowAction
          action={turnOffIncomingMailAction}
          label={t('turnOff.label')}
          ariaLabel={tCommon('onOff.turnOffNamed', { name: t('title') })}
          variant="danger-subtle"
          confirm={{
            title: t('turnOff.title'),
            description: t('turnOff.description'),
            confirmLabel: t('turnOff.confirmLabel'),
          }}
        />
      )}
    </SettingRow>
  );
}
