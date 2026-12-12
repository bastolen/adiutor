/**
 * @file The Access tokens card on the Security page (decision 0081): the
 * person's tokens for the API that are still in use, a button that makes one
 * (shown once, then never again) and a Revoke button per token. Shown only
 * while a staff Admin allows access tokens. Its text comes from
 * `account.security.tokens`.
 */
'use client';

import { KeyRound, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect } from 'react';

import { ReturnToField, useRecentConfirmation } from '@/components/auth/recent-confirmation';
import Button from '@/components/ui/button';
import Card from '@/components/ui/card';
import CopyButton from '@/components/ui/copy-button';
import IconRow from '@/components/ui/icon-row';
import Modal from '@/components/ui/modal';
import RadioField from '@/components/ui/radio-field';
import ResultAlert from '@/components/ui/result-alert';
import RowAction from '@/components/ui/row-action';
import SelectField from '@/components/ui/select-field';
import { useSignedInAs } from '@/components/ui/signed-in-as';
import { fieldControl } from '@/components/ui/styles';
import TextField from '@/components/ui/text-field';
import { useToast } from '@/components/ui/toast';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';
import { API_TOKEN_LIFETIMES, MAX_API_TOKEN_NAME_LENGTH } from '@/lib/api-tokens';
import cn from '@/lib/cn';
import formatDate from '@/lib/format';
import useReaderTimeZone from '@/lib/i18n/use-reader-time-zone';

import { createApiTokenAction, revokeApiTokenAction } from './actions';

/** The card's anchor, which the step-up page and the security notices come back to. */
const SECTION = 'access-tokens';

/** How long a new token lasts unless its owner picks otherwise, in days. */
const DEFAULT_LIFETIME = '90';

/** A token as the card lists it: never the token itself. */
export interface AccessTokenRow {
  /** Its ID. */
  id: string;
  /** What its owner called it. */
  name: string;
  /** Its first characters, to tell it apart. */
  start: string;
  /** When it stops working. */
  expiresAt: Date;
  /** When it was last used, or `null` until it is. */
  lastUsedAt: Date | null;
  /** Whether it may change things too (the `write` scope), not only read. */
  changes: boolean;
}

/**
 * The token just made, in a read-only field (selected on focus) with a
 * button that copies it, saying it won't be shown again.
 *
 * @param props - Component props.
 * @param props.token - The token.
 * @param props.onClose - Closes the dialog: the token is never shown again.
 */
function NewToken({ token, onClose }: { token: string; onClose: () => void }) {
  const t = useTranslations('account.security.tokens');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 rounded-lg border border-success/30 bg-success-soft p-4">
        <p role="status" className="text-sm font-medium text-success">
          {t('made')}
        </p>
        <p className="text-sm text-foreground">{t('shownOnce')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label={t('tokenLabel')}
            readOnly
            value={token}
            onFocus={(event) => event.currentTarget.select()}
            className={cn(fieldControl, 'h-10 min-w-0 flex-1 font-mono')}
          />
          <CopyButton value={token} label={t('copy')} />
        </div>
      </div>
      <div className="flex justify-end">
        <Button variant="primary" onClick={onClose}>
          {t('done')}
        </Button>
      </div>
    </div>
  );
}

/**
 * The form in the dialog: the token's name and how long it lasts; then the
 * token once it's made.
 *
 * @param props - Component props.
 * @param props.onMade - Called once the token is made.
 * @param props.onClose - Closes the dialog.
 */
function NewTokenForm({ onMade, onClose }: { onMade: () => void; onClose: () => void }) {
  const t = useTranslations('account.security.tokens');
  const tActions = useTranslations('common.actions');
  // Through the shared hook's `onSubmit`, so a refused submit keeps what was typed.
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    createApiTokenAction,
    null,
  );
  const token = result?.ok ? result.data?.token : undefined;
  useEffect(() => {
    if (token) {
      onMade();
    }
  }, [token, onMade]);
  if (token) {
    return <NewToken token={token} onClose={onClose} />;
  }
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      {/* The page and card to come back to, if the action sends the user to confirm first. */}
      <ReturnToField />
      <ResultAlert result={result} errorsOnly />
      <TextField
        label={t('nameLabel')}
        name="name"
        description={t('nameHint')}
        autoComplete="off"
        required
        maxLength={MAX_API_TOKEN_NAME_LENGTH}
      />
      <div className="sm:max-w-xs">
        <SelectField
          label={t('lifetimeLabel')}
          name="lifetimeDays"
          options={API_TOKEN_LIFETIMES.map((days) => ({
            value: String(days),
            label: t('lifetime', { days }),
          }))}
          defaultValue={DEFAULT_LIFETIME}
        />
      </div>
      <fieldset>
        <legend className="mb-3 text-sm font-medium text-foreground">{t('accessLegend')}</legend>
        <div className="flex flex-col gap-3">
          <RadioField
            name="access"
            value="read"
            label={t('accessRead')}
            description={t('accessReadHint')}
            defaultChecked
          />
          <RadioField
            name="access"
            value="write"
            label={t('accessWrite')}
            description={t('accessWriteHint')}
          />
        </div>
      </fieldset>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          {tActions('cancel')}
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          {t('create')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Lists the person's tokens in use and lets them make and revoke them.
 * Making one sends them to confirm it's them first when they haven't lately;
 * once it's made, the dialog shows it once, and closing the dialog then
 * toasts the success (a toast while the dialog is open would take its
 * Escape). Nothing changes while a staff member is signed in as the user.
 *
 * @param props - Component props.
 * @param props.tokens - The tokens in use, newest first.
 */
export default function AccessTokensCard({ tokens }: { tokens: readonly AccessTokenRow[] }) {
  const t = useTranslations('account.security.tokens');
  const locale = useLocale();
  const timeZone = useReaderTimeZone();
  const { askToConfirm } = useRecentConfirmation(SECTION);
  const changesOff = useSignedInAs();
  const showToast = useToast();
  const [open, setOpen] = useTransientState(false);
  const [made, setMade] = useTransientState(false);

  /**
   * Opens or closes the dialog; closing it once a token was made toasts that.
   *
   * @param next - Whether it's open.
   */
  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next && made) {
      showToast?.(t('made'));
      setMade(false);
    }
  };

  return (
    <Card
      id={SECTION}
      title={t('title')}
      description={t('description')}
      actions={
        <Button
          size="sm"
          disabled={changesOff}
          onClick={() => {
            if (!askToConfirm()) {
              openChange(true);
            }
          }}
        >
          <Plus aria-hidden="true" />
          {t('add')}
        </Button>
      }
      flush
    >
      {tokens.length === 0 ? (
        <p className="border-t border-border px-6 py-4 text-sm text-muted-foreground">
          {t('none')}
        </p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {tokens.map((token) => (
            <IconRow
              key={token.id}
              icon={<KeyRound className="size-4" />}
              iconClassName="text-muted-foreground"
              title={token.name}
              truncateTitle
              control={
                <RowAction
                  action={revokeApiTokenAction}
                  fields={{ token: token.id }}
                  label={t('revoke')}
                  ariaLabel={t('revokeNamed', { name: token.name })}
                  variant="danger-subtle"
                  confirm={{
                    title: t('revokeTitle', { name: token.name }),
                    description: t('revokeDescription'),
                  }}
                  doneMessage={t('revoked', { name: token.name })}
                />
              }
            >
              <span className="font-mono">{token.start}…</span>
              {' · '}
              {t('expires', { date: formatDate(token.expiresAt, locale, timeZone) })}
              {' · '}
              {token.lastUsedAt
                ? t('lastUsed', { date: formatDate(token.lastUsedAt, locale, timeZone) })
                : t('neverUsed')}
              {token.changes && (
                <>
                  {' · '}
                  {t('changes')}
                </>
              )}
            </IconRow>
          ))}
        </ul>
      )}
      <Modal
        open={open}
        onOpenChange={openChange}
        title={t('addTitle')}
        description={t('addDescription')}
      >
        {/* Closing unmounts the form, so each opening starts afresh. */}
        <NewTokenForm onMade={() => setMade(true)} onClose={() => openChange(false)} />
      </Modal>
    </Card>
  );
}
