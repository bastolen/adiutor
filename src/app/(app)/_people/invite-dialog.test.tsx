/**
 * @file Tests for the Invite button of the staff and of a company's members,
 * and its dialog: it closes once everyone is invited, stays while someone
 * isn't, and asks for a confirmation before it opens where every role needs
 * one.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';

import renderInLocale from '../../../../tests/i18n/render';
import ConfirmationWindow from '../../../../tests/ui/confirmation-window';
import { inviteAction } from './invitation-actions';
import InviteDialog from './invite-dialog';

/** Where the mocked router was sent. */
const { push } = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({
  /**
   * Mocked router.
   *
   * @returns A router that notes where it's sent.
   */
  useRouter: () => ({ push, refresh: vi.fn() }),
}));

vi.mock('./invitation-actions', () => ({ inviteAction: vi.fn() }));

/** The roles that can be given. */
const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'support', label: 'Support' },
];

afterEach(() => {
  vi.mocked(inviteAction).mockReset();
  push.mockReset();
});

describe('InviteDialog', () => {
  it('stays open while someone wasn’t invited, with their address, and closes once all are', async () => {
    vi.mocked(inviteAction)
      .mockResolvedValueOnce({
        ok: true,
        message: '1 of 2 invitations sent.',
        data: {
          lines: [
            { email: 'ann@adiutor.test', ok: true, message: 'Invitation sent.' },
            { email: 'pat@adiutor.test', ok: false, message: 'Already on the staff.' },
          ],
        },
      })
      .mockResolvedValue({ ok: true, message: 'Invitation sent to pat@adiutor.test.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <InviteDialog companyId={null} roles={ROLES} />);

    const invite = screen.getByRole('button', { name: 'Invite' });
    await user.click(invite);
    const dialog = within(screen.getByRole('dialog', { name: 'Invite by email' }));
    const emails = dialog.getByRole('textbox', { name: 'Email addresses' });
    await user.type(emails, 'ann@adiutor.test pat@adiutor.test');
    await user.click(dialog.getByRole('button', { name: 'Send invitations' }));
    expect(await dialog.findByText(/Already on the staff\./)).toBeVisible();
    expect(emails).toHaveValue('pat@adiutor.test');

    await user.click(dialog.getByRole('button', { name: 'Send invitations' }));
    expect(await screen.findByRole('button', { name: 'Invite' })).toHaveFocus();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on Cancel without inviting anyone', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <InviteDialog companyId={null} roles={ROLES} />);

    await user.click(screen.getByRole('button', { name: 'Invite' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(inviteAction).not.toHaveBeenCalled();
  });

  it('asks to confirm before the staff’s dialog opens, and opens a company’s without', async () => {
    const user = userEvent.setup();
    const { unmount } = renderInLocale(
      'en-US',
      <ConfirmationWindow windowOpen={false} returnTo="/admin/settings/staff">
        <InviteDialog companyId={null} roles={ROLES} />
      </ConfirmationWindow>,
    );
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    expect(push).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();

    renderInLocale(
      'en-US',
      <ConfirmationWindow windowOpen={false} returnTo="/companies/adiutor-tests/members">
        <InviteDialog companyId="company-1" roles={ROLES} />
      </ConfirmationWindow>,
    );
    await user.click(screen.getByRole('button', { name: 'Invite' }));
    expect(push).toHaveBeenCalledOnce();
    expect(screen.getByRole('dialog', { name: 'Invite by email' })).toBeVisible();
  });

  it('can’t be opened while a staff member is signed in as the user', () => {
    renderInLocale(
      'en-US',
      <>
        <InviteDialog companyId="company-1" roles={ROLES} />
        <SignedInAsMarker />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Invite' })).toBeDisabled();
  });
});
