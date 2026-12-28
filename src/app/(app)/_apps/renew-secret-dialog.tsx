/**
 * @file The dialog that renews a confidential app's client secret, on its
 * page, and then shows the new one once. Its text comes from
 * `apps`, which the page passes through `ClientMessages`.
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

import { renewAppSecretAction } from './actions';
import AppSecret from './app-secret';

/**
 * What the dialog asks, then the new secret once it's renewed.
 *
 * @param props - Component props.
 * @param props.company - The company's URL name, or `null` for an app of the staff's.
 * @param props.id - The app's ID.
 * @param props.onRenewed - Called once the secret is renewed.
 * @param props.onClose - Closes the dialog.
 */
function RenewSecretForm({
  company,
  id,
  onRenewed,
  onClose,
}: {
  company: string | null;
  id: string;
  onRenewed: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('apps.renew');
  const tActions = useTranslations('common.actions');
  const signedInAs = useSignedInAs();
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    renewAppSecretAction,
    null,
  );
  const secret = result?.ok ? result.data?.secret : undefined;
  useEffect(() => {
    if (secret) {
      onRenewed();
    }
  }, [secret, onRenewed]);
  if (secret) {
    return <AppSecret done={t('renewed')} secret={secret} onClose={onClose} />;
  }
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        <input type="hidden" name="company" value={company ?? ''} />
        <input type="hidden" name="app" value={id} />
        {/* The page and card to come back to, if the action sends the user to confirm first. */}
        <ReturnToField />
        <ResultAlert result={result} errorsOnly />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {tActions('cancel')}
          </Button>
          <Button type="submit" variant="danger" loading={pending} disabled={signedInAs}>
            {t('confirm')}
          </Button>
        </div>
      </ChangesFieldset>
    </form>
  );
}

/**
 * "Renew secret", which sends the user to confirm it's them first when they
 * haven't lately, then asks before the old secret stops working and shows
 * the new one once. Closing the dialog after that, however it's closed,
 * toasts the success (a toast while the dialog is open would take its Escape).
 *
 * @param props - Component props.
 * @param props.company - The company's URL name, or `null` for an app of the staff's.
 * @param props.id - The app's ID.
 */
export default function RenewSecretDialog({ company, id }: { company: string | null; id: string }) {
  const t = useTranslations('apps.renew');
  const { askToConfirm } = useRecentConfirmation();
  // Turned off while a staff member is signed in as the user, as the server refuses it then.
  const buttonState = useChangeButtonState({
    disabled: false,
    focusableWhenDisabled: false,
    allowedWhileSignedInAs: false,
  });
  const showToast = useToast();
  const [open, setOpen] = useTransientState(false);
  const [renewed, setRenewed] = useTransientState(false);
  // Stable, so the form closing doesn't report the same one again.
  const noteRenewed = useCallback(() => setRenewed(true), [setRenewed]);
  /**
   * Opens or closes the dialog; closing it once the secret was renewed toasts that.
   *
   * @param next - Whether it's open.
   */
  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next && renewed) {
      showToast?.(t('renewed'));
      setRenewed(false);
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
        {t('button')}
      </Button>
      <Modal
        open={open}
        onOpenChange={openChange}
        title={t('title')}
        description={t('description')}
      >
        <RenewSecretForm
          company={company}
          id={id}
          onRenewed={noteRenewed}
          onClose={() => openChange(false)}
        />
      </Modal>
    </>
  );
}
