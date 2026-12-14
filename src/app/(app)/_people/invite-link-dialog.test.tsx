/**
 * @file Tests for "Create invite link" and its dialog: the lifetimes it
 * offers, the link it shows once, and when it asks for a confirmation.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';
import { Toaster } from '@/components/ui/toast';
import { defined } from '@/lib/defined';

import renderInLocale from '../../../../tests/i18n/render';
import ConfirmationWindow from '../../../../tests/ui/confirmation-window';
import { createInviteLinkAction } from './invitation-actions';
import InviteLinkDialog from './invite-link-dialog';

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

vi.mock('./invitation-actions', () => ({ createInviteLinkAction: vi.fn() }));

/** Role options as the page passes them for a company. */
const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'client', label: 'Client' },
];

/** The link the mocked action creates. */
const URL = 'https://adiutor.test/invite/once';

afterEach(() => {
  vi.mocked(createInviteLinkAction).mockReset();
  push.mockReset();
});

describe('InviteLinkDialog', () => {
  it('offers the lifetimes the server accepts, 7 days by default', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <InviteLinkDialog companyId="company-1" roles={ROLES} />);
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));

    const validity = screen.getByRole('combobox', { name: 'Valid for' });
    expect(validity).toHaveTextContent('7 days');
    await user.click(validity);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '1 day',
      '7 days',
      '30 days',
    ]);
  });

  it('words the lifetimes with the plural of each language', async () => {
    const user = userEvent.setup();
    renderInLocale('es-ES', <InviteLinkDialog companyId="company-1" roles={ROLES} />);
    await user.click(screen.getByRole('button', { name: 'Crear enlace de invitación' }));

    await user.click(screen.getByRole('combobox', { name: 'Válido durante' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      '1 día',
      '7 días',
      '30 días',
    ]);
  });

  it('shows the link once it’s created, and starts afresh the next time', async () => {
    vi.mocked(createInviteLinkAction).mockResolvedValue({
      ok: true,
      message: 'Invite link created.',
      data: { url: URL },
    });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <>
        <Toaster />
        <InviteLinkDialog companyId="company-1" roles={ROLES} />
      </>,
    );
    const open = screen.getByRole('button', { name: 'Create invite link' });
    await user.click(open);
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));

    expect(await screen.findByRole('textbox', { name: 'Invite link' })).toHaveValue(URL);
    const [, formData] = defined(vi.mocked(createInviteLinkAction).mock.calls[0], 'the call');
    expect(Object.fromEntries(formData)).toEqual({
      companyId: 'company-1',
      role: 'client',
      validDays: '7',
    });

    await user.keyboard('{Escape}');
    await waitFor(() => expect(open).toHaveFocus());
    expect(await screen.findByText('Invite link created.')).toBeInTheDocument();
    await user.click(open);
    expect(screen.queryByRole('textbox', { name: 'Invite link' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Role' })).toBeVisible();

    // Closing it without creating another says nothing new.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(open).toHaveFocus());
    expect(screen.getAllByText('Invite link created.')).toHaveLength(1);
  });

  it('stays open with the reason when creating is refused', async () => {
    vi.mocked(createInviteLinkAction).mockResolvedValue({ ok: false, message: 'Too many links.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <InviteLinkDialog companyId="company-1" roles={ROLES} />);
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many links.');
    expect(screen.getByRole('dialog', { name: 'Create invite link' })).toBeVisible();
  });

  it('asks to confirm before the staff’s dialog opens, and in a company’s once Admin is chosen', async () => {
    const user = userEvent.setup();
    const { unmount } = renderInLocale(
      'en-US',
      <ConfirmationWindow windowOpen={false} returnTo="/admin/settings/staff">
        <InviteLinkDialog companyId={null} roles={ROLES} />
      </ConfirmationWindow>,
    );
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    expect(push).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();

    renderInLocale(
      'en-US',
      <ConfirmationWindow windowOpen={false} returnTo="/companies/adiutor-tests/members">
        <InviteLinkDialog companyId="company-1" roles={ROLES} />
      </ConfirmationWindow>,
    );
    await user.click(screen.getByRole('button', { name: 'Create invite link' }));
    expect(screen.getByRole('button', { name: 'Create invite link' })).toBeVisible();
    await user.click(screen.getByRole('combobox', { name: 'Role' }));
    await user.click(screen.getByRole('option', { name: 'Admin' }));
    expect(screen.queryByRole('button', { name: 'Create invite link' })).toBeNull();
    expect(screen.getByRole('link', { name: /^Confirm it.s you$/ })).toBeVisible();
  });

  it('can’t be opened while a staff member is signed in as the user', () => {
    renderInLocale(
      'en-US',
      <>
        <InviteLinkDialog companyId="company-1" roles={ROLES} />
        <SignedInAsMarker />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Create invite link' })).toBeDisabled();
  });
});
