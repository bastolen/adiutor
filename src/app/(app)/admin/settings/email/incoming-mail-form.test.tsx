/**
 * @file Tests for the Incoming mail form on Settings' Integrations tab: what
 * it starts from, what it says about a saved password (which it never holds),
 * Turn off only while a mailbox is saved, and the note that asks for a
 * confirmation first.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecentConfirmationProvider } from '@/components/auth/recent-confirmation';
import { defined } from '@/lib/defined';
import type { ImapView } from '@/lib/incoming-mail';

import renderInLocale from '../../../../../../tests/i18n/render';
import { saveIncomingMailAction, turnOffIncomingMailAction } from './incoming-mail-actions';
import IncomingMailForm from './incoming-mail-form';

vi.mock('next/navigation', () => ({
  /**
   * Mocked router.
   *
   * @returns A router that goes nowhere.
   */
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock('./incoming-mail-actions', () => ({
  saveIncomingMailAction: vi.fn(),
  turnOffIncomingMailAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(saveIncomingMailAction).mockReset();
  vi.mocked(turnOffIncomingMailAction).mockReset();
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

describe('IncomingMailForm', () => {
  it('says replies by email are off without a mailbox, and offers no Turn off', () => {
    renderInLocale('en-US', <IncomingMailForm current={null} />);

    expect(screen.getByText('Replies by email are off until a mailbox is set up.')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Security' })).toHaveTextContent('TLS');
    expect(screen.getByLabelText('Password')).toBeRequired();
    expect(screen.queryByRole('button', { name: 'Turn off' })).toBeNull();
  });

  it('starts from the saved mailbox, with its password left out and said to be kept', () => {
    renderInLocale('en-US', <IncomingMailForm current={SAVED} />);

    expect(screen.queryByText('Replies by email are off until a mailbox is set up.')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Server' })).toHaveValue('imap.adiutor.test');
    expect(screen.getByRole('spinbutton', { name: 'Port' })).toHaveValue(993);
    expect(screen.getByRole('combobox', { name: 'Security' })).toHaveTextContent('TLS');
    expect(screen.getByRole('textbox', { name: 'Username' })).toHaveValue('replies@adiutor.test');
    expect(screen.getByRole('textbox', { name: 'Reply address' })).toHaveValue(
      'support@adiutor.test',
    );
    const password = screen.getByLabelText('Password');
    expect(password).toHaveValue('');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(password).not.toBeRequired();
    expect(password).toHaveAccessibleDescription(
      'A password is saved. Leave this empty to keep it while the server, port and username stay the same.',
    );
    expect(screen.getByRole('button', { name: 'Test and save incoming mail' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Turn off' })).toBeVisible();
  });

  it('sends what was typed, and empties the password once it’s saved', async () => {
    vi.mocked(saveIncomingMailAction).mockResolvedValue({
      ok: true,
      message: 'Incoming mail saved.',
    });
    const user = userEvent.setup();
    renderInLocale('en-US', <IncomingMailForm current={SAVED} />);

    const password = screen.getByLabelText('Password');
    await user.type(password, 'a-new-password');
    await user.click(screen.getByRole('button', { name: 'Test and save incoming mail' }));

    expect(await screen.findByText('Incoming mail saved.')).toBeInTheDocument();
    await waitFor(() => expect(password).toHaveValue(''));
    const formData = defined(vi.mocked(saveIncomingMailAction).mock.calls[0], 'the call')[1];
    expect(formData.get('host')).toBe('imap.adiutor.test');
    expect(formData.get('security')).toBe('tls');
    expect(formData.get('password')).toBe('a-new-password');
    expect(formData.get('replyAddress')).toBe('support@adiutor.test');
    // What isn't secret stays as it was saved.
    expect(screen.getByRole('textbox', { name: 'Server' })).toHaveValue('imap.adiutor.test');
  });

  it('asks to confirm first, instead of the button, when a confirmation is needed', () => {
    renderInLocale(
      'en-US',
      <RecentConfirmationProvider
        required
        confirmedUntil={null}
        serverTime={Date.now()}
        returnTo="/admin/settings/integrations"
      >
        <IncomingMailForm current={SAVED} />
      </RecentConfirmationProvider>,
    );

    expect(
      screen.getByText('Changing incoming mail needs you to confirm it’s you first.'),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Test and save incoming mail' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Server' })).toHaveValue('imap.adiutor.test');
  });
});
