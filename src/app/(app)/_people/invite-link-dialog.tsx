/**
 * @file The button that creates a single-use invite link, on the Invite links
 * card, and its dialog: the form, then the link, shown once. Text from the
 * `people` namespace, which the page passes with `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect } from 'react';

import {
  ConfirmFirstNote,
  ReturnToField,
  useRecentConfirmation,
} from '@/components/auth/recent-confirmation';
import Button from '@/components/ui/button';
import Modal, { useStaysOpenWhile } from '@/components/ui/modal';
import ResultAlert from '@/components/ui/result-alert';
import SelectField, { type SelectOption } from '@/components/ui/select-field';
import ShownOnce from '@/components/ui/shown-once';
import { ChangesFieldset, useChangeButtonState, useSignedInAs } from '@/components/ui/signed-in-as';
import { useToast } from '@/components/ui/toast';
import { useTransientActionState, useTransientState } from '@/components/ui/use-transient-state';
import { INVITE_LINK_VALIDITY_DAYS } from '@/lib/invitation-lifetimes';

import { createInviteLinkAction } from './invitation-actions';
import useConfirmBeforeGrant from './use-confirm-before-grant';

/**
 * Props for {@link InviteLinkDialog}.
 */
interface InviteLinkDialogProps {
  /** The company the link is for, or `null` for staff. */
  companyId: string | null;
  /** Roles that can be given, named in the reader's language. */
  roles: readonly SelectOption[];
}

/**
 * Role and validity fields, then the link once it's created. A link for a
 * staff role, or a company's Admin role, needs a recent confirmation: while
 * the user doesn't have one, a note with a link to confirm replaces the
 * buttons.
 *
 * @param props - Component props.
 * @param props.companyId - The company the link is for, or `null` for staff.
 * @param props.roles - Roles that can be given, named in the reader's language.
 * @param props.onCreated - Called once the link is created.
 * @param props.onClose - Closes the dialog.
 */
function InviteLinkForm({
  companyId,
  roles,
  onCreated,
  onClose,
}: InviteLinkDialogProps & { onCreated: () => void; onClose: () => void }) {
  const t = useTranslations('people');
  const tActions = useTranslations('common.actions');
  // Changes are turned off while a staff member is signed in as the user.
  const changesOff = useSignedInAs();
  // How long a link can stay valid, from the lifetimes the server accepts.
  const validityOptions: readonly SelectOption[] = INVITE_LINK_VALIDITY_DAYS.map((days) => ({
    value: String(days),
    label: t('inviteLinkForm.validity', { days }),
  }));
  const [result, formAction, pending, onSubmit] = useTransientActionState(
    createInviteLinkAction,
    null,
  );
  const url = result?.ok ? result.data?.url : undefined;
  const [role, setRole] = useTransientState(roles.at(-1)?.value ?? '');
  const confirmFirst = useConfirmBeforeGrant(companyId, role);
  // Closing while it's being created would lose the link, which is never shown again.
  useStaysOpenWhile(pending);
  useEffect(() => {
    if (url) {
      onCreated();
    }
  }, [url, onCreated]);

  if (url) {
    return (
      <ShownOnce
        made={t('inviteLinkForm.made')}
        description={t('inviteLinkForm.shownOnce')}
        label={t('inviteLinkForm.link')}
        value={url}
        copyLabel={t('inviteLinkForm.copy')}
        onClose={onClose}
      />
    );
  }
  return (
    <form action={formAction} onSubmit={onSubmit} className="flex flex-col gap-5">
      <ChangesFieldset>
        {/* Empty means the staff. */}
        <input type="hidden" name="companyId" value={companyId ?? ''} />
        {/* The page and card to come back to, if the action sends the user to confirm first. */}
        <ReturnToField />
        <ResultAlert result={result} errorsOnly />
        <SelectField
          label={t('inviteLinkForm.role')}
          name="role"
          options={roles}
          value={role}
          onValueChange={setRole}
          disabled={changesOff}
        />
        <SelectField
          label={t('inviteLinkForm.validFor')}
          name="validDays"
          options={validityOptions}
          defaultValue="7"
          disabled={changesOff}
        />
        {confirmFirst ? (
          <ConfirmFirstNote>{t('confirmBeforeGrant')}</ConfirmFirstNote>
        ) : (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              {tActions('cancel')}
            </Button>
            <Button type="submit" loading={pending} disabled={changesOff}>
              {t('inviteLinkForm.submit')}
            </Button>
          </div>
        )}
      </ChangesFieldset>
    </form>
  );
}

/**
 * "Create invite link" and its dialog. For the staff, whose every role needs
 * a recent confirmation to give, it asks for that before the dialog opens.
 * Once the link is created the dialog shows it, once; closing it then,
 * however it's closed, toasts the success (a toast while the dialog is open
 * would take its Escape).
 */
export default function InviteLinkDialog({ companyId, roles }: InviteLinkDialogProps) {
  const t = useTranslations('people.inviteLinkForm');
  const { askToConfirm } = useRecentConfirmation();
  const showToast = useToast();
  const buttonState = useChangeButtonState({
    disabled: false,
    focusableWhenDisabled: false,
    allowedWhileSignedInAs: false,
  });
  const [open, setOpen] = useTransientState(false);
  const [created, setCreated] = useTransientState(false);
  // Stable, so the form closing doesn't report the same one again.
  const noteCreated = useCallback(() => setCreated(true), [setCreated]);
  /**
   * Opens or closes the dialog; closing it once a link was created toasts that.
   *
   * @param next - Whether it's open.
   */
  const openChange = (next: boolean) => {
    setOpen(next);
    if (!next && created) {
      showToast?.(t('made'));
      setCreated(false);
    }
  };
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        {...buttonState}
        onClick={() => {
          if (companyId !== null || !askToConfirm()) {
            openChange(true);
          }
        }}
      >
        {t('open')}
      </Button>
      <Modal open={open} onOpenChange={openChange} title={t('open')} description={t('description')}>
        {/* Closing unmounts the form, so each opening starts afresh. */}
        <InviteLinkForm
          companyId={companyId}
          roles={roles}
          onCreated={noteCreated}
          onClose={() => openChange(false)}
        />
      </Modal>
    </>
  );
}
