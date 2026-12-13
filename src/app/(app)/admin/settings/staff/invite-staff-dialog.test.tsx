/**
 * @file Tests for the Invite button on the Staff tab of Settings and its
 * dialog: it closes once everyone is invited, stays while someone isn't, and
 * asks for a confirmation before it opens.
 */
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';

import renderInLocale from '../../../../../../tests/i18n/render';
import { inviteAction } from '../../../_people/invitation-actions';
import InviteStaffDialog from './invite-staff-dialog';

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

vi.mock('../../../_people/invitation-actions', () => ({ inviteAction: vi.fn() }));

/** The roles that can be given. */
const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'support', label: 'Support' },
];

afterEach(() => {
  vi.mocked(inviteAction).mockReset();
  push.mockReset();
});

describe('InviteStaffDialog', () => {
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
    renderInLocale('en-US', <InviteStaffDialog roles={ROLES} />);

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
    renderInLocale('en-US', <InviteStaffDialog roles={ROLES} />);

    await user.click(screen.getByRole('button', { name: 'Invite' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(inviteAction).not.toHaveBeenCalled();
  });

  it('asks to confirm before the dialog opens, when that’s needed', async () => {
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <RecentConfirmationProvider
        required
        confirmedUntil={null}
        serverTime={Date.now()}
        returnTo="/admin/settings/staff"
      >
        <InviteStaffDialog roles={ROLES} />
      </RecentConfirmationProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Invite' }));
    expect(push).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
