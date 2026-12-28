/**
 * @file Tests for the dialog that adds an app: its fields, what it sends
 * (redirect addresses one per line, Read or Read and write), and the client
 * ID and secret shown once after it's added, without a toast while the
 * dialog is open.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';
import { Toaster } from '@/components/ui/toast';
import { defined } from '@/lib/defined';

import { addAppAction } from './actions';
import AddAppDialog from './add-app-dialog';

vi.mock('./actions', () => ({ addAppAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addAppAction).mockReset();
});

describe('AddAppDialog', () => {
  it('opens with the fields of a new app, sending what’s chosen', async () => {
    vi.mocked(addAppAction).mockResolvedValue({ ok: false, message: 'Not now.' });
    const user = userEvent.setup();
    render(<AddAppDialog company={null} />);

    await user.click(screen.getByRole('button', { name: 'Add app' }));
    expect(screen.getByRole('dialog', { name: 'Add an app' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Runs on a server, with a secret/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /^Read\b(?! and)/ })).toBeChecked();

    expect(screen.getByRole('radio', { name: /^Everyone/ })).toBeChecked();

    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Procurement sync');
    await user.click(screen.getByRole('radio', { name: /^Only the staff/ }));
    await user.click(screen.getByRole('radio', { name: /Runs on a device, without a secret/ }));
    await user.click(screen.getByRole('radio', { name: /Read and write/ }));
    await user.type(
      screen.getByRole('textbox', { name: 'Redirect addresses' }),
      'dev.adiutor.sync:/callback{Enter}http://127.0.0.1/callback',
    );
    await user.click(screen.getAllByRole('button', { name: 'Add app' }).at(-1) ?? document.body);

    await waitFor(() => expect(addAppAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(addAppAction).mock.calls[0], 'the call')[1];
    expect(formData.get('name')).toBe('Procurement sync');
    expect(formData.get('audience')).toBe('staff');
    expect(formData.get('kind')).toBe('public');
    expect(formData.get('access')).toBe('write');
    expect(formData.get('redirectUris')).toBe(
      'dev.adiutor.sync:/callback\nhttp://127.0.0.1/callback',
    );
    // A refusal stays in the dialog.
    expect(await screen.findByText('Not now.')).toBeInTheDocument();
  });

  it('shows the client ID and the secret once it’s added, and says so once', async () => {
    vi.mocked(addAppAction).mockResolvedValue({
      ok: true,
      message: 'App added.',
      data: { clientId: '0195-client-id', secret: 'ads_c2VjcmV0LXNlY3JldC1zZWNyZXQ' },
    });
    const user = userEvent.setup();
    render(
      <>
        <Toaster />
        <AddAppDialog company={null} />
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'Add app' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Procurement sync');
    await user.type(
      screen.getByRole('textbox', { name: 'Redirect addresses' }),
      'https://sync.adiutor.dev/callback',
    );
    await user.click(screen.getAllByRole('button', { name: 'Add app' }).at(-1) ?? document.body);

    expect(await screen.findByRole('textbox', { name: 'Client secret' })).toHaveValue(
      'ads_c2VjcmV0LXNlY3JldC1zZWNyZXQ',
    );
    expect(screen.getByText('0195-client-id')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('App added. Copy the client secret');

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('App added.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add app' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getAllByText('App added.')).toHaveLength(1);
  });

  it('shows only the client ID for an app on a device', async () => {
    vi.mocked(addAppAction).mockResolvedValue({
      ok: true,
      message: 'App added.',
      data: { clientId: '0195-client-id', secret: null },
    });
    const user = userEvent.setup();
    render(<AddAppDialog company={null} />);

    await user.click(screen.getByRole('button', { name: 'Add app' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Sync');
    await user.type(
      screen.getByRole('textbox', { name: 'Redirect addresses' }),
      'dev.adiutor.sync:/cb',
    );
    await user.click(screen.getAllByRole('button', { name: 'Add app' }).at(-1) ?? document.body);

    expect(await screen.findByText('0195-client-id')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Client secret' })).not.toBeInTheDocument();
  });

  it('never asks who a company’s own app is for, and sends whose it is', async () => {
    vi.mocked(addAppAction).mockResolvedValue({ ok: false, message: 'Not now.' });
    const user = userEvent.setup();
    render(<AddAppDialog company="adiutor-tests" />);

    await user.click(screen.getByRole('button', { name: 'Add app' }));
    expect(screen.queryByRole('radio', { name: /^Everyone/ })).not.toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Desk tool');
    await user.type(
      screen.getByRole('textbox', { name: 'Redirect addresses' }),
      'https://adiutor.test/cb',
    );
    await user.click(screen.getAllByRole('button', { name: 'Add app' }).at(-1) ?? document.body);

    await waitFor(() => expect(addAppAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(addAppAction).mock.calls[0], 'the call')[1];
    expect(formData.get('company')).toBe('adiutor-tests');
    expect(formData.has('audience')).toBe(false);
  });

  it('is turned off while a staff member is signed in as the user', () => {
    render(
      <>
        <div>
          <SignedInAsMarker />
        </div>
        <AddAppDialog company="adiutor-tests" />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Add app' })).toBeDisabled();
  });
});
