/**
 * @file The dialog that adds an app, on Settings' Integrations tab and a
 * company's Apps tab, and then
 * shows its client ID and, for an app that keeps one, its secret once. Its
 * text comes from `apps`, which the page passes through
 * `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect } from 'react';

import { ReturnToField, useRecentConfirmation } from '@/components/auth/recent-confirmation';
import Button from '@/components/ui/button';
import Modal from '@/components/ui/modal';
import ResultAlert from '@/components/ui/result-alert';
import { ChangesFieldset, useChangeButtonState, useSignedInAs } from '@/components/ui/signed-in-as';
import { useToast } from '@/components/ui/toast';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';

import { addAppAction } from './actions';
import AppFields from './app-fields';
import AppSecret from './app-secret';

/**
 * The form in the dialog, then the client ID and secret once it's added.
 *
 * @param props - Component props.
 * @param props.company - The company's URL name, or `null` for an app of the staff's.
 * @param props.onAdded - Called once the app is added.
 * @param props.onClose - Closes the dialog.
 */
function AddAppForm({
  company,
  onAdded,
  onClose,
}: {
  company: string | null;
  onAdded: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('apps');
  const tActions = useTranslations('common.actions');
  const signedInAs = useSignedInAs();
  // Through the shared hook's `onSubmit`, so a refused submit keeps what was typed.
  const [result, formAction, pending, onSubmit] = useTransientActionState(addAppAction, null);
  const added = result?.ok ? result.data : undefined;
  useEffect(() => {
    if (added) {
      onAdded();
    }
  }, [added, onAdded]);
  if (added) {
    return (
      <AppSecret
        done={t('add.added')}
        clientId={added.clientId}
        secret={added.secret}
        onClose={onClose}
      />
    );
  }
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        {/* The page and card to come back to, if the action sends the user to confirm first. */}
        <ReturnToField />
        <ResultAlert result={result} errorsOnly />
        <input type="hidden" name="company" value={company ?? ''} />
        <AppFields forCompany={company !== null} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {tActions('cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={pending} disabled={signedInAs}>
            {t('add.confirm')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}

/**
 * "Add app", which sends the user to confirm it's them first when they
 * haven't lately, then opens a dialog with the app's fields. Once it's
 * added, the dialog shows its client ID and secret, once; closing it then,
 * however it's closed, toasts the success (a toast while the dialog is open
 * would take its Escape). A refusal stays in the dialog, with what was typed.
 *
 * @param props - Component props.
 * @param props.company - The company's URL name, or `null` for an app of the staff's.
 */
export default function AddAppDialog({ company }: { company: string | null }) {
  const t = useTranslations('apps');
  const { askToConfirm } = useRecentConfirmation();
  // Turned off while a staff member is signed in as the user, as the server refuses it then.
  const buttonState = useChangeButtonState({
    disabled: false,
    focusableWhenDisabled: false,
    allowedWhileSignedInAs: false,
  });
  const showToast = useToast();
  const [open, setOpen] = useTransientState(false);
  const [added, setAdded] = useTransientState(false);
  // Stable, so the form closing doesn't report the same one again.
  const noteAdded = useCallback(() => setAdded(true), [setAdded]);
  /**
   * Opens or closes the dialog; closing it once an app was added toasts that.
   *
   * @param next - Whether it's open.
   */
  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next && added) {
      showToast?.(t('add.added'));
      setAdded(false);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        {...buttonState}
        onClick={() => {
          if (askToConfirm()) {
            return;
          }
          openChange(true);
        }}
      >
        {t('add.button')}
      </Button>
      <Modal
        open={open}
        onOpenChange={openChange}
        title={t('add.title')}
        description={t('add.description')}
      >
        {/* Closing unmounts the form, so each opening starts afresh. */}
        <AddAppForm company={company} onAdded={noteAdded} onClose={() => openChange(false)} />
      </Modal>
    </>
  );
}
