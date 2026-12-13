/**
 * @file Tests for the Mail server row on Settings' General tab: what
 * the row says, what its dialog starts from and says about a saved password
 * (which it never holds), the sender locked by `EMAIL_FROM`, what it sends,
 * and what it shows while the environment chooses the mail server.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { SmtpView } from '@/lib/smtp';

import renderInLocale from '../../../../../../tests/i18n/render';
import saveMailServerAction from './actions';
import MailServerRow from './mail-server-row';

vi.mock('./actions', () => ({ default: vi.fn() }));

afterEach(() => {
  vi.mocked(saveMailServerAction).mockReset();
});

/** A mail server saved in Settings, as the page gets it. */
const SAVED: SmtpView = {
  host: 'smtp.adiutor.test',
  port: 587,
  security: 'starttls',
  username: 'mailer@adiutor.test',
  hasPassword: true,
  from: { name: 'Adiutor Tests', address: 'no-reply@adiutor.test' },
};

/** The sender of {@link SAVED}, as one line. */
const SENDER = 'Adiutor Tests <no-reply@adiutor.test>';

/**
 * Renders the row with a mail server from Settings, and opens its dialog.
 *
 * @param view - The saved mail server, or `null`.
 * @param environmentSender - The sender `EMAIL_FROM` chooses, if any.
 * @returns The user and the dialog.
 */
async function openDialog(view: SmtpView | null, environmentSender: string | null = null) {
  const user = userEvent.setup();
  renderInLocale(
    'en-US',
    <MailServerRow
      server={{ source: 'settings', view }}
      sender={environmentSender ?? SENDER}
      environmentSender={environmentSender}
    />,
  );
  await user.click(
    screen.getByRole('button', { name: view ? 'Edit Mail server' : 'Set up Mail server' }),
  );
  return { user, dialog: within(screen.getByRole('dialog', { name: 'Mail server' })) };
}

describe('MailServerRow', () => {
  it('says no mail server is set up yet, with an empty form to set one up', async () => {
    const { dialog } = await openDialog(null);

    expect(screen.getByText('Not set up')).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'Server' })).toHaveValue('');
    expect(dialog.getByRole('combobox', { name: 'Security' })).toHaveTextContent('TLS');
  });

  it('shows the server and the sender, and starts its dialog from them without the password', async () => {
    const { dialog } = await openDialog(SAVED);

    expect(screen.getByText('smtp.adiutor.test')).toBeInTheDocument();
    expect(screen.getByText(`Emails go out from ${SENDER}.`)).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'Server' })).toHaveValue('smtp.adiutor.test');
    expect(dialog.getByRole('spinbutton', { name: 'Port' })).toHaveValue(587);
    expect(dialog.getByRole('combobox', { name: 'Security' })).toHaveTextContent('STARTTLS');
    expect(dialog.getByRole('textbox', { name: 'Username' })).toHaveValue('mailer@adiutor.test');
    expect(dialog.getByRole('textbox', { name: 'Sender name' })).toHaveValue('Adiutor Tests');
    expect(dialog.getByRole('textbox', { name: 'Sender address' })).toHaveValue(
      'no-reply@adiutor.test',
    );
    const password = dialog.getByLabelText('Password');
    expect(password).toHaveValue('');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(password).not.toBeRequired();
    expect(password).toHaveAccessibleDescription(
      'A password is saved. Leave this empty to keep it while the server, port and username stay the same.',
    );
    expect(
      dialog.getByText(
        'Saving sends a test email to you through this server, then tells every staff Admin, you included.',
      ),
    ).toBeVisible();
  });

  it('locks the sender EMAIL_FROM chooses, says why, and doesn’t send it', async () => {
    vi.mocked(saveMailServerAction).mockResolvedValue({ ok: true, message: 'Mail server saved.' });
    const { user, dialog } = await openDialog(SAVED, 'Adiutor <mail@adiutor.test>');

    const sender = dialog.getByRole('textbox', { name: 'Sender' });
    expect(sender).toBeDisabled();
    expect(sender).toHaveValue('Adiutor <mail@adiutor.test>');
    expect(sender).toHaveAccessibleDescription(
      "Chosen in the server's environment (EMAIL_FROM), so it can't be changed here.",
    );
    expect(dialog.queryByRole('textbox', { name: 'Sender address' })).toBeNull();

    await user.click(dialog.getByRole('button', { name: 'Test and save mail server' }));
    await waitFor(() => expect(saveMailServerAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(saveMailServerAction).mock.calls[0], 'the call')[1];
    expect(formData.has('fromAddress')).toBe(false);
    expect(formData.has('sender')).toBe(false);
  });

  it('keeps what was typed when the server is refused, then closes once it’s saved, without keeping the password', async () => {
    vi.mocked(saveMailServerAction)
      .mockResolvedValueOnce({ ok: false, message: 'The mail server refused the login.' })
      .mockResolvedValue({ ok: true, message: 'Mail server saved.' });
    const { user, dialog } = await openDialog(SAVED);

    await user.type(dialog.getByLabelText('Password'), 'a-new-password');
    await user.click(dialog.getByRole('combobox', { name: 'Security' }));
    await user.click(screen.getByRole('option', { name: /^TLS/ }));
    await user.click(dialog.getByRole('button', { name: 'Test and save mail server' }));
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      'The mail server refused the login.',
    );
    expect(dialog.getByLabelText('Password')).toHaveValue('a-new-password');
    expect(dialog.getByRole('combobox', { name: 'Security' })).toHaveTextContent(/^TLS/);

    await user.click(dialog.getByRole('button', { name: 'Test and save mail server' }));
    expect(await screen.findByText('Mail server saved.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    const formData = defined(vi.mocked(saveMailServerAction).mock.calls[1], 'the call')[1];
    expect(formData.get('host')).toBe('smtp.adiutor.test');
    expect(formData.get('security')).toBe('tls');
    expect(formData.get('password')).toBe('a-new-password');
    expect(formData.get('fromAddress')).toBe('no-reply@adiutor.test');

    await user.click(screen.getByRole('button', { name: 'Edit Mail server' }));
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('only shows the mail server SMTP_URL names, never a password', async () => {
    const user = userEvent.setup();
    const reason = "Chosen in the server's environment (SMTP_URL), so it can't be changed here.";
    renderInLocale(
      'en-US',
      <MailServerRow
        server={{
          source: 'environment',
          view: {
            host: 'localhost',
            port: 1025,
            security: 'none',
            username: null,
            hasPassword: false,
          },
        }}
        sender={SENDER}
        environmentSender={null}
      />,
    );

    expect(screen.getByText(reason)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Edit Mail server' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'View Mail server' }));
    const dialog = screen.getByRole('dialog', { name: 'Mail server' });
    expect(dialog).toHaveAccessibleDescription(reason);
    for (const text of ['localhost', '1025', 'None', 'Without signing in', SENDER]) {
      expect(within(dialog).getByText(text)).toBeVisible();
    }
    expect(within(dialog).queryByRole('textbox')).toBeNull();
  });

  it('says so when the environment’s address can’t be read', () => {
    renderInLocale(
      'en-US',
      <MailServerRow
        server={{ source: 'environment', view: null }}
        sender="Adiutor"
        environmentSender={null}
      />,
    );

    expect(
      screen.getByText(
        "The server's environment chooses the mail server, but its address can't be read.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
