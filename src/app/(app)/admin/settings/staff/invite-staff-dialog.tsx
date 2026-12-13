/**
 * @file The Invite button of the People card on the Staff tab of Settings,
 * and its dialog with the form that invites people to the staff by email
 * (decision 0083). Its text comes from `admin.settings.staff.invite` and, for
 * the form, `people`, which the page passes through `ClientMessages`.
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

import InviteForm from '../../../_people/invite-form';

/**
 * The button and its dialog. Every staff role needs a recent confirmation
 * to give, so the button asks for it before anything is typed. The dialog
 * closes once every invitation went out; while some didn't, it stays with
 * what happened to each address.
 *
 * @param props - Component props.
 * @param props.roles - The staff roles that can be given, named in the reader's language.
 */
export default function InviteStaffDialog({ roles }: { roles: readonly SelectOption[] }) {
  const t = useTranslations('admin.settings.staff.invite');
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
        size="sm"
        aria-haspopup="dialog"
        {...buttonState}
        onClick={() => {
          if (!askToConfirm()) {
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
        description={t('description', { days: INVITATION_VALID_DAYS })}
        size="wide"
      >
        <InviteForm companyId={null} roles={roles} onClose={close} />
      </Modal>
    </>
  );
}
