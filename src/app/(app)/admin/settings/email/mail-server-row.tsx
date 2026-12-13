/**
 * @file The Mail server row of Settings' Email card (decision 0045): the
 * server emails go out through and their sender, and the dialog that sets
 * them up, or, while the server's environment chooses the mail server
 * (`SMTP_URL`), the one that shows it. Its text comes from
 * `admin.settings.email.server`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import SelectField from '@/components/ui/select-field';
import useSetByEnvironment from '@/components/ui/set-by-environment';
import SettingDialog from '@/components/ui/setting-dialog';
import SettingRow from '@/components/ui/setting-row';
import SettingView from '@/components/ui/setting-view';
import TextField from '@/components/ui/text-field';
import {
  SMTP_FIELD_MAX_LENGTH,
  SMTP_SECURITIES,
  type SmtpSecurity,
  type SmtpView,
} from '@/lib/smtp';

import saveMailServerAction from './actions';
import MailServerDetails from './mail-server-details';

/** What every text field of the form shares: not the user's own data, and never spell-checked. */
const TEXT = {
  autoComplete: 'off',
  spellCheck: false,
  maxLength: SMTP_FIELD_MAX_LENGTH,
} as const;

/**
 * The fields, starting from the saved mail server. The password is never
 * shown: a saved one is kept while its field is left empty and the server,
 * port and username stay the same. While `EMAIL_FROM` chooses the sender,
 * its field is locked and says why (and isn't sent).
 *
 * @param props - Field props.
 * @param props.current - The saved mail server, without its password, or `null`.
 * @param props.environmentSender - The sender `EMAIL_FROM` chooses, or `null`.
 */
function MailServerFields({
  current,
  environmentSender,
}: {
  current: SmtpView | null;
  environmentSender: string | null;
}) {
  const t = useTranslations('admin.settings.email.server');
  const setByEnvironment = useSetByEnvironment();
  const [security, setSecurity] = useState<SmtpSecurity>(current?.security ?? 'tls');
  return (
    <>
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
        onValueChange={(value) => setSecurity(value as SmtpSecurity)}
        options={SMTP_SECURITIES.map((option) => ({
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
        defaultValue={current?.username ?? undefined}
        description={t('usernameHint')}
      />
      <TextField
        label={t('password')}
        name="password"
        type="password"
        autoComplete="new-password"
        maxLength={SMTP_FIELD_MAX_LENGTH}
        description={current?.hasPassword ? t('passwordSaved') : undefined}
      />
      {environmentSender === null ? (
        <>
          <TextField
            {...TEXT}
            label={t('fromName')}
            name="fromName"
            defaultValue={current?.from.name ?? undefined}
            description={t('fromNameHint')}
          />
          <TextField
            {...TEXT}
            label={t('fromAddress')}
            name="fromAddress"
            type="email"
            defaultValue={current?.from.address}
            description={t('fromAddressHint')}
            required
          />
        </>
      ) : (
        <TextField
          label={t('sender')}
          name="sender"
          defaultValue={environmentSender}
          description={setByEnvironment('EMAIL_FROM')}
          disabled
        />
      )}
      <p className="text-sm text-muted-foreground">{t('whoIsTold')}</p>
    </>
  );
}

/** Props for {@link MailServerRow}. */
interface MailServerRowProps {
  /** The mail server Settings chose, or the environment's, which is `null` when its URL can't be read. */
  server:
    | { source: 'settings'; view: SmtpView | null }
    | { source: 'environment'; view: Omit<SmtpView, 'from'> | null };
  /** The sender emails go out from, as one line. */
  sender: string;
  /** The sender `EMAIL_FROM` chooses, or `null`. */
  environmentSender: string | null;
}

/**
 * The row. Saving tries the mail server first (a test email to the staff
 * Admin saving it) and needs a recent confirmation, which the button asks
 * for before its dialog opens.
 */
export default function MailServerRow({ server, sender, environmentSender }: MailServerRowProps) {
  const t = useTranslations('admin.settings.email.server');
  const tCommon = useTranslations('common');
  const setByEnvironment = useSetByEnvironment();
  if (server.source === 'environment') {
    return server.view === null ? (
      <SettingRow name={t('title')} value={t('unreadable')} note={setByEnvironment('SMTP_URL')} />
    ) : (
      <SettingRow name={t('title')} value={server.view.host} note={setByEnvironment('SMTP_URL')}>
        <SettingView name={t('title')} description={setByEnvironment('SMTP_URL')}>
          <MailServerDetails view={server.view} sender={sender} />
        </SettingView>
      </SettingRow>
    );
  }
  return (
    <SettingRow
      name={t('title')}
      value={server.view?.host ?? tCommon('notSetUp')}
      note={server.view && t('goesOut', { sender })}
    >
      <SettingDialog
        name={t('title')}
        description={t('description')}
        action={saveMailServerAction}
        saveLabel={t('save')}
        setUp={server.view === null}
        confirmFirst
      >
        <MailServerFields current={server.view} environmentSender={environmentSender} />
      </SettingDialog>
    </SettingRow>
  );
}
