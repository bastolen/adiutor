/**
 * @file Tests for the Incoming mail row on Settings' General tab: what
 * the row says, what its dialog starts from and says about a saved password
 * (which it never holds), Turn off only while a mailbox is saved, asking for
 * a confirmation first, and what it shows while the environment chooses the
 * mailbox.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { defined } from '@/lib/defined';
import type { ImapView } from '@/lib/incoming-mail';

import renderInLocale from '../../../../../../tests/i18n/render';
import { saveIncomingMailAction, turnOffIncomingMailAction } from './incoming-mail-actions';
import IncomingMailRow from './incoming-mail-row';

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

vi.mock('./incoming-mail-actions', () => ({
  saveIncomingMailAction: vi.fn(),
  turnOffIncomingMailAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(saveIncomingMailAction).mockReset();
  vi.mocked(turnOffIncomingMailAction).mockReset();
  push.mockReset();
});

/** A mailbox saved in Settings, as the page gets it. */
const SAVED: ImapView = {
  host: 'imap.adiutor.test',
  port: 993,
  security: 'tls',
  username: 'replies@adiutor.test',
  hasPassword: true,
  replyAddress: 'support@adiutor.test',
};

describe('IncomingMailRow', () => {
  it('says replies by email are off without a mailbox, and offers no Turn off', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <IncomingMailRow mailbox={{ source: 'settings', view: null }} />);

    expect(screen.getByText('Not set up')).toBeVisible();
    expect(screen.getByText('Replies by email are off until a mailbox is set up.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Turn off Incoming mail' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Set up Incoming mail' }));
    expect(screen.getByRole('combobox', { name: 'Security' })).toHaveTextContent('TLS');
    expect(screen.getByLabelText('Password')).toBeRequired();
  });

  it('starts from the saved mailbox without its password, and sends what was typed', async () => {
    vi.mocked(saveIncomingMailAction).mockResolvedValue({
      ok: true,
      message: 'Incoming mail saved.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <IncomingMailRow mailbox={{ source: 'settings', view: SAVED }} />);
    expect(screen.getByText('imap.adiutor.test')).toBeVisible();
    expect(screen.getByText('Replies go to support@adiutor.test.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Edit Incoming mail' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Incoming mail' }));
    expect(dialog.getByRole('textbox', { name: 'Server' })).toHaveValue('imap.adiutor.test');
    expect(dialog.getByRole('spinbutton', { name: 'Port' })).toHaveValue(993);
    expect(dialog.getByRole('textbox', { name: 'Username' })).toHaveValue('replies@adiutor.test');
    const password = dialog.getByLabelText('Password');
    expect(password).toHaveValue('');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(password).not.toBeRequired();
    expect(password).toHaveAccessibleDescription(
      'A password is saved. Leave this empty to keep it while the server, port and username stay the same.',
    );

    await user.type(password, 'a-new-password');
    await user.click(dialog.getByRole('button', { name: 'Test and save incoming mail' }));
    expect(await screen.findByText('Incoming mail saved.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    const formData = defined(vi.mocked(saveIncomingMailAction).mock.calls[0], 'the call')[1];
    expect(Object.fromEntries(formData)).toEqual({
      host: 'imap.adiutor.test',
      security: 'tls',
      port: '993',
      username: 'replies@adiutor.test',
      password: 'a-new-password',
      replyAddress: 'support@adiutor.test',
    });
  });

  it('turns replies by email off, asking first', async () => {
    vi.mocked(turnOffIncomingMailAction).mockResolvedValue({ ok: true, message: 'Off.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <IncomingMailRow mailbox={{ source: 'settings', view: SAVED }} />);

    await user.click(screen.getByRole('button', { name: 'Turn off Incoming mail' }));
    expect(turnOffIncomingMailAction).not.toHaveBeenCalled();
    const question = within(screen.getByRole('alertdialog'));
    await user.click(question.getByRole('button', { name: /^Turn off/ }));
    await waitFor(() => expect(turnOffIncomingMailAction).toHaveBeenCalledOnce());
  });

  it('sends the staff Admin to confirm before the dialog opens, when that’s needed', async () => {
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <RecentConfirmationProvider
        required
        confirmedUntil={null}
        serverTime={Date.now()}
        returnTo="/admin/settings"
      >
        <IncomingMailRow mailbox={{ source: 'settings', view: SAVED }} />
      </RecentConfirmationProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Edit Incoming mail' }));
    expect(push).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(encodeURIComponent('/admin/settings')),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('only shows the mailbox IMAP_URL names, never a password', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <IncomingMailRow mailbox={{ source: 'environment', view: SAVED }} />);

    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'View Incoming mail' }));
    const dialog = screen.getByRole('dialog', { name: 'Incoming mail' });
    expect(dialog).toHaveAccessibleDescription(
      "Chosen in the server's environment (IMAP_URL), so it can't be changed here.",
    );
    for (const text of [
      'imap.adiutor.test',
      '993',
      'TLS',
      'replies@adiutor.test',
      'support@adiutor.test',
    ]) {
      expect(within(dialog).getByText(text)).toBeVisible();
    }
    expect(within(dialog).queryByRole('textbox')).toBeNull();
  });

  it('says so when the environment’s address can’t be read', () => {
    renderInLocale('en-US', <IncomingMailRow mailbox={{ source: 'environment', view: null }} />);

    expect(
      screen.getByText(
        'The server’s environment chooses the mailbox, but its address can’t be read.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
