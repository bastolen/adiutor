/**
 * @file Tests for the Access tokens card on the Security page: the tokens in
 * use with their start, expiry and last use; making one sends its name and
 * lifetime and shows the token once; and revoking asks first.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster } from '@/components/ui/toast';
import { defined } from '@/lib/defined';

import AccessTokensCard from './access-tokens-card';
import { createApiTokenAction, revokeApiTokenAction } from './actions';

vi.mock('./actions', () => ({ createApiTokenAction: vi.fn(), revokeApiTokenAction: vi.fn() }));

afterEach(() => {
  vi.mocked(createApiTokenAction).mockReset();
  vi.mocked(revokeApiTokenAction).mockReset();
});

/** A token in use, made for a weekly report, never used. */
const TOKEN = {
  id: '01890a5d-ac96-774b-bcce-b302099a8057',
  name: 'Weekly report',
  start: 'ad_x7Kq1',
  expiresAt: new Date('2027-03-01T12:00:00Z'),
  lastUsedAt: null,
  changes: false,
};

describe('AccessTokensCard', () => {
  it('lists the tokens in use, or says there are none', () => {
    const { rerender } = render(<AccessTokensCard tokens={[TOKEN]} />);
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent('Weekly report');
    expect(row).toHaveTextContent('ad_x7Kq1…');
    expect(row).toHaveTextContent('Expires');
    expect(row).toHaveTextContent('Not used yet');
    expect(row).not.toHaveTextContent('Reads and writes');
    expect(within(row).getByRole('button', { name: 'Revoke Weekly report' })).toBeEnabled();

    rerender(<AccessTokensCard tokens={[{ ...TOKEN, changes: true }]} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('Reads and writes');

    rerender(<AccessTokensCard tokens={[]} />);
    expect(screen.getByText('No access tokens yet.')).toBeInTheDocument();
  });

  it('makes a token with a name, a lifetime and what it may do, and shows it once', async () => {
    vi.mocked(createApiTokenAction).mockResolvedValue({
      ok: true,
      message: 'Access token made.',
      data: { token: 'ad_secret-token' },
    });
    const user = userEvent.setup();
    render(
      <>
        <Toaster />
        <AccessTokensCard tokens={[]} />
      </>,
    );

    await user.click(screen.getByRole('button', { name: 'Make token' }));
    const dialog = screen.getByRole('dialog', { name: 'Make an access token' });
    expect(within(dialog).getByRole('radio', { name: 'Read' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Read and write' })).not.toBeChecked();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Weekly report');
    await user.click(within(dialog).getByRole('radio', { name: 'Read and write' }));
    await user.click(within(dialog).getByRole('button', { name: 'Make token' }));

    await waitFor(() => expect(createApiTokenAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(createApiTokenAction).mock.calls[0], 'the call')[1];
    expect(formData.get('name')).toBe('Weekly report');
    expect(formData.get('lifetimeDays')).toBe('90');
    expect(formData.get('access')).toBe('write');
    expect(await screen.findByRole('textbox', { name: 'Access token' })).toHaveValue(
      'ad_secret-token',
    );
    expect(screen.getByRole('status')).toHaveTextContent('Access token made.');

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue('ad_secret-token')).not.toBeInTheDocument();

    // Opening it again and cancelling doesn't say so a second time.
    expect(await screen.findByText('Access token made.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Make token' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getAllByText('Access token made.')).toHaveLength(1);
  });

  it('asks before it revokes a token', async () => {
    vi.mocked(revokeApiTokenAction).mockResolvedValue({ ok: true, message: 'Revoked.' });
    const user = userEvent.setup();
    render(<AccessTokensCard tokens={[TOKEN]} />);

    await user.click(screen.getByRole('button', { name: 'Revoke Weekly report' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Revoke Weekly report?' });
    expect(revokeApiTokenAction).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => expect(revokeApiTokenAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(revokeApiTokenAction).mock.calls[0], 'the call')[1];
    expect(formData.get('token')).toBe(TOKEN.id);
  });
});
