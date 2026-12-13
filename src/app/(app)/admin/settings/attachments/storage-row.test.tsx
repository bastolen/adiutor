/**
 * @file Tests for the "Where files are kept" row on Settings' Requests
 * tab: what the row says, the drivers its dialog offers, the fields of the
 * one chosen, what it says about a saved secret (which it never holds), what
 * it sends, and what it shows while the environment chooses the storage.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { StorageView } from '@/lib/storage';

import renderInLocale from '../../../../../../tests/i18n/render';
import { saveStorageAction, setUpStorageAction } from './actions';
import StorageRow from './storage-row';

vi.mock('./actions', () => ({ saveStorageAction: vi.fn(), setUpStorageAction: vi.fn() }));

afterEach(() => {
  vi.mocked(saveStorageAction).mockReset();
  vi.mocked(setUpStorageAction).mockReset();
});

/** A host key's fingerprint, as `ssh-keygen -lf` prints one. */
const HOST_KEY = 'SHA256:8Tn3u1YtizSXC8tJi132t6S2H2YZA9+pMADqWxgBdls';

/** A folder on this server. */
const FOLDER: StorageView = { driver: 'local', dir: '/data/attachments' };

/** A folder on an SFTP server. */
const SFTP: StorageView = {
  driver: 'sftp',
  host: 'files.adiutor.test',
  port: 2222,
  username: 'adiutor',
  hostKey: HOST_KEY,
  dir: '/srv/adiutor',
  signsInWith: 'password',
};

/** A bucket. */
const BUCKET: StorageView = {
  driver: 's3',
  endpoint: 'https://files.adiutor.test',
  region: 'auto',
  bucket: 'adiutor',
  accessKeyId: 'key-id',
  forcePathStyle: true,
};

/**
 * Renders the row with a storage from Settings, and opens its dialog.
 *
 * @param view - The saved storage, or `null`.
 * @param vercel - Whether Adiutor runs on Vercel.
 * @returns The user, the dialog and how to take the row away.
 */
async function openDialog(view: StorageView | null, vercel = false) {
  const user = userEvent.setup();
  const { unmount } = renderInLocale(
    'en-US',
    <StorageRow storage={{ source: 'settings', view }} vercel={vercel} setUp={view && true} />,
  );
  await user.click(
    screen.getByRole('button', {
      name: view ? 'Edit Where files are kept' : 'Set up Where files are kept',
    }),
  );
  return {
    user,
    dialog: within(screen.getByRole('dialog', { name: 'Where files are kept' })),
    unmount,
  };
}

describe('StorageRow', () => {
  it('says nothing is chosen yet, and offers a folder only off Vercel', async () => {
    const { user, dialog, unmount } = await openDialog(null);

    expect(screen.getByText('Not set up')).toBeInTheDocument();
    expect(
      screen.getByText('No storage is chosen yet, so nobody can attach files.'),
    ).toBeInTheDocument();
    await user.click(dialog.getByRole('combobox', { name: 'Storage' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('A folder on this server'),
      expect.stringContaining('An S3-compatible bucket'),
      expect.stringContaining('A folder on another server (SFTP)'),
    ]);
    unmount();

    const onVercel = await openDialog(null, true);
    await onVercel.user.click(onVercel.dialog.getByRole('combobox', { name: 'Storage' }));
    expect(screen.getAllByRole('option')).toHaveLength(2);
    expect(screen.queryByRole('option', { name: /A folder on this server/ })).toBeNull();
  });

  it('starts from a saved SFTP server, with its secret left out and said to be kept', async () => {
    const { dialog } = await openDialog(SFTP);

    expect(screen.getAllByText('A folder on another server (SFTP)')[0]).toBeInTheDocument();
    expect(screen.getByText('files.adiutor.test:/srv/adiutor')).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'Server' })).toHaveValue('files.adiutor.test');
    expect(dialog.getByRole('spinbutton', { name: 'Port' })).toHaveValue(2222);
    expect(dialog.getByRole('textbox', { name: 'Host key fingerprint' })).toHaveValue(HOST_KEY);
    const password = dialog.getByLabelText('Password');
    expect(password).toHaveValue('');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
    expect(password).toHaveAccessibleDescription(
      'A password is saved. Leave both empty to keep it while the server, port and user stay the same.',
    );
  });

  it('keeps a saved bucket’s secret unless another is typed, and forgets what was typed', async () => {
    vi.mocked(saveStorageAction).mockResolvedValue({ ok: true, message: 'Storage saved.' });
    const { user, dialog } = await openDialog(BUCKET);

    expect(screen.getByText('adiutor (https://files.adiutor.test)')).toBeInTheDocument();
    const secret = dialog.getByLabelText('Secret access key');
    expect(secret).not.toBeRequired();
    expect(secret).toHaveAccessibleDescription(
      'A secret key is saved. Leave this empty to keep it while the service address and the access key stay the same.',
    );
    expect(dialog.getByRole('checkbox', { name: 'Bucket in the path' })).toBeChecked();
    await user.type(secret, 'a-new-secret');
    await user.click(dialog.getByRole('button', { name: 'Test and save storage' }));

    expect(await screen.findByText('Storage saved.')).toBeInTheDocument();
    const formData = defined(vi.mocked(saveStorageAction).mock.calls[0], 'the call')[1];
    expect(formData.get('secretAccessKey')).toBe('a-new-secret');
    await user.click(screen.getByRole('button', { name: 'Edit Where files are kept' }));
    expect(screen.getByLabelText('Secret access key')).toHaveValue('');
  });

  it('sends only the chosen driver’s fields, and keeps them when it’s refused', async () => {
    vi.mocked(saveStorageAction).mockResolvedValue({ ok: false, message: 'No such folder.' });
    const { user, dialog } = await openDialog(null);

    await user.click(dialog.getByRole('combobox', { name: 'Storage' }));
    await user.click(screen.getByRole('option', { name: /A folder on this server/ }));
    await user.type(dialog.getByRole('textbox', { name: 'Folder' }), '/data/attachments');
    await user.click(dialog.getByRole('button', { name: 'Test and save storage' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent('No such folder.');
    expect(
      Object.fromEntries(defined(vi.mocked(saveStorageAction).mock.calls[0], 'it')[1]),
    ).toEqual({ driver: 'local', dir: '/data/attachments' });
    expect(dialog.getByRole('textbox', { name: 'Folder' })).toHaveValue('/data/attachments');
  });

  it('only shows the storage the environment chose, without its secret', async () => {
    const user = userEvent.setup();
    const reason =
      "Chosen in the server's environment (ATTACHMENTS_STORAGE), so it can't be changed here.";
    renderInLocale(
      'en-US',
      <StorageRow storage={{ source: 'environment', view: SFTP }} vercel={false} setUp />,
    );

    expect(screen.getByText(reason)).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'View Where files are kept' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Where files are kept' }));
    expect(dialog.getByText('files.adiutor.test')).toBeVisible();
    expect(dialog.getByText('A password')).toBeVisible();
    expect(dialog.queryByRole('textbox')).toBeNull();
  });

  it('says attachments are off when the environment turned them off', () => {
    renderInLocale(
      'en-US',
      <StorageRow storage={{ source: 'environment', view: null }} vercel={false} setUp={null} />,
    );
    expect(
      screen.getByText(
        "Attachments are turned off in the server's environment (ATTACHMENTS_STORAGE=off).",
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers to set up the environment’s folder that isn’t Adiutor’s yet, asking first', async () => {
    vi.mocked(setUpStorageAction).mockResolvedValue({ ok: true, message: 'Folder set up.' });
    const user = userEvent.setup();
    renderInLocale(
      'en-US',
      <StorageRow storage={{ source: 'environment', view: FOLDER }} vercel={false} setUp={false} />,
    );

    expect(screen.getByText(/This folder isn’t set up for attached files yet/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Set up this folder' }));
    const question = screen.getByRole('alertdialog', { name: 'Set up this folder?' });
    expect(question).toHaveTextContent('Do this only if it’s the right folder');
    await user.click(within(question).getByRole('button', { name: 'Set up folder' }));
    await waitFor(() => expect(setUpStorageAction).toHaveBeenCalledTimes(1));
  });

  it('says how to set up a folder chosen here, and offers nothing for one that couldn’t be checked', () => {
    const { unmount } = renderInLocale(
      'en-US',
      <StorageRow storage={{ source: 'settings', view: FOLDER }} vercel={false} setUp={false} />,
    );
    expect(screen.getByText(/test and save it again to set it up/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Set up this folder' })).toBeNull();
    unmount();

    renderInLocale(
      'en-US',
      <StorageRow storage={{ source: 'environment', view: FOLDER }} vercel={false} setUp={null} />,
    );
    expect(screen.queryByRole('button', { name: 'Set up this folder' })).toBeNull();
  });
});
