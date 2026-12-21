/**
 * @file The Invite button of a company's members and of the staff (on
 * Settings' Staff tab), and its dialog with the form that invites people by
 * email (decision 0083). Its text comes from `people`, which the page passes
 * with `ClientMessages`.
 */
'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

import { useRecentConfirmation } from '@/components/auth/recent-confirmation';
import Button from '@/components/ui/button';
import Modal from '@/components/ui/modal';
import type { SelectOption } from '@/components/ui/select-field';
import { useChangeButtonState } from '@/components/ui/signed-in-as';
import { useTransientState } from '@/components/ui/use-transient-state';
import { INVITATION_VALID_DAYS } from '@/lib/invitation-lifetimes';

import InviteForm from './invite-form';

/** Props for {@link InviteDialog}. */
interface InviteDialogProps {
  /** The company to invite to, or `null` for the staff. */
  companyId: string | null;
  /** Roles that can be given, named in the reader's language. */
  roles: readonly SelectOption[];
  /** `secondary` on a page whose one primary button is another. Defaults to `primary`. */
  variant?: 'primary' | 'secondary';
}

/**
 * The button and its dialog. Every staff role needs a recent confirmation to
 * give, so for the staff the button asks for it before the dialog opens; in a
 * company only its Admin role does, so there the form asks once that role is
 * chosen. The dialog closes once every invitation went out; while some
 * didn't, it stays with what happened to each address.
 */
export default function InviteDialog({ companyId, roles, variant = 'primary' }: InviteDialogProps) {
  const t = useTranslations('people.inviteDialog');
  const { askToConfirm } = useRecentConfirmation();
  const buttonState = useChangeButtonState({
    disabled: false,
    focusableWhenDisabled: false,
    allowedWhileSignedInAs: false,
  });
  const [open, setOpen] = useTransientState(false);
  const close = useCallback(() => setOpen(false), [setOpen]);
  return (
    <>
      <Button
        variant={variant}
        size="sm"
        aria-haspopup="dialog"
        {...buttonState}
        onClick={() => {
          if (companyId !== null || !askToConfirm()) {
            setOpen(true);
          }
        }}
      >
        {t('open')}
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t('title')}
        description={t('description', {
          target: companyId === null ? 'staff' : 'company',
          days: INVITATION_VALID_DAYS,
        })}
        size="wide"
      >
        <InviteForm companyId={companyId} roles={roles} onClose={close} />
      </Modal>
    </>
  );
}
