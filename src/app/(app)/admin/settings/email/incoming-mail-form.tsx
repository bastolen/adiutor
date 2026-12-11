/**
 * @file The Incoming mail card's form, while Settings chooses the mailbox:
 * its server, security, login and the address replies go to, tried and saved
 * together, and Turn off once one is saved. Its text comes from
 * `admin.settings.email.incoming`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import {
  ConfirmFirstNote,
  ReturnToField,
  useRecentConfirmation,
} from '@/components/auth/recent-confirmation';
import Button from '@/components/ui/button';
import ResultAlert from '@/components/ui/result-alert';
import RowAction from '@/components/ui/row-action';
import SelectField from '@/components/ui/select-field';
import { ChangesFieldset, useSignedInAs } from '@/components/ui/signed-in-as';
import TextField from '@/components/ui/text-field';
import { useTransientActionState } from '@/components/ui/use-transient-state';
import {
  IMAP_FIELD_MAX_LENGTH,
  IMAP_SECURITIES,
  type ImapSecurity,
  type ImapView,
} from '@/lib/incoming-mail';

import { saveIncomingMailAction, turnOffIncomingMailAction } from './incoming-mail-actions';

/** What every text field of the form shares: not the user's own data, and never spell-checked. */
const TEXT = {
  autoComplete: 'off',
  spellCheck: false,
  maxLength: IMAP_FIELD_MAX_LENGTH,
} as const;

/**
 * The mailbox's form, starting from the saved one. The password is never
 * shown: a saved one is kept while its field is left empty and the server,
 * port, security and username stay the same. Saving tries the mailbox first
 * (a login that also creates the folder mails move to) and needs a recent
 * confirmation: until there is one, a note with a link to confirm stands
 * where the button would be, so nothing typed is lost.
 *
 * The form isn't cleared after a save (`resetOnSuccess: false`): it shows
 * what was saved, and only the password is emptied, which is never shown
 * again. The security chosen stays, like what's typed in the other fields,
 * also on the way back from confirming.
 *
 * @param props - Form props.
 * @param props.current - The saved mailbox, without its password, or `null`.
 */
export default function IncomingMailForm({ current }: { current: ImapView | null }) {
  const t = useTranslations('admin.settings.email.incoming');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  const { mustConfirm } = useRecentConfirmation();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    saveIncomingMailAction,
    null,
    { resetOnSuccess: false },
  );
  const [security, setSecurity] = useState<ImapSecurity>(current?.security ?? 'tls');
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (result?.ok) {
      // Saved: the password typed goes, as a saved one is never shown.
      form.current?.querySelectorAll<HTMLInputElement>('[data-secret]').forEach((field) => {
        // eslint-disable-next-line no-param-reassign -- emptying the field is the point
        field.value = '';
      });
    }
  }, [result]);

  return (
    <div className="flex flex-col gap-5">
      <form ref={form} action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
        <ChangesFieldset>
          <ResultAlert result={result} />
          <ReturnToField />
          {current === null && <p className="text-sm text-muted-foreground">{t('none')}</p>}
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
            disabled={changesOff}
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
            data-secret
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
          {mustConfirm ? (
            <ConfirmFirstNote>{t('confirmFirst')}</ConfirmFirstNote>
          ) : (
            <div>
              <Button type="submit" loading={pending} disabled={changesOff}>
                {t('save')}
              </Button>
            </div>
          )}
        </ChangesFieldset>
      </form>
      {current !== null && (
        <div>
          <RowAction
            action={turnOffIncomingMailAction}
            label={t('turnOff.label')}
            variant="danger-subtle"
            confirm={{
              title: t('turnOff.title'),
              description: t('turnOff.description'),
              confirmLabel: t('turnOff.confirmLabel'),
            }}
          />
        </div>
      )}
    </div>
  );
}
