/**
 * @file Tests for the Apps card on a user's Manage tab: the user's connected
 * apps, the empty state, and disconnecting names the user and asks first.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { disconnectUserAppAction } from '../actions';
import AppsCard from './apps-card';

vi.mock('../actions', () => ({ disconnectUserAppAction: vi.fn() }));

afterEach(() => {
  vi.mocked(disconnectUserAppAction).mockReset();
});

/** A connection of "Adiutor Sync" that reads and writes, until disconnected. */
const CONNECTION = {
  id: '01890a5d-ac96-774b-bcce-b302099a8057',
  appId: '01890a5d-ac96-774b-bcce-b302099a8058',
  appName: 'Adiutor Sync',
  company: 'Adiutor Tests',
  scopes: ['read' as const, 'write' as const],
  createdAt: new Date('2027-01-05T12:00:00Z'),
  expiresAt: null,
  lastUsedAt: new Date('2027-02-01T12:00:00Z'),
};

describe('AppsCard on the Manage tab', () => {
  it('lists the connected apps, or says there are none', () => {
    const { rerender } = render(
      <AppsCard userName="Pat" connections={[CONNECTION]} timeZone="UTC" />,
    );
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent('Adiutor Sync');
    expect(row).toHaveTextContent('Reads and writes');
    expect(row).toHaveTextContent('Until disconnected');
    expect(row).toHaveTextContent('Adiutor Tests’s own app');

    rerender(<AppsCard userName="Pat" connections={[]} timeZone="UTC" />);
    expect(screen.getByText('No apps connected.')).toBeInTheDocument();
  });

  it('asks before it disconnects an app, saying the user is told', async () => {
    vi.mocked(disconnectUserAppAction).mockResolvedValue({ ok: true, message: 'Done.' });
    const user = userEvent.setup();
    render(<AppsCard userName="Pat" connections={[CONNECTION]} timeZone="UTC" />);

    await user.click(screen.getByRole('button', { name: 'Disconnect Adiutor Sync' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Disconnect Adiutor Sync?' });
    expect(dialog).toHaveTextContent('Pat is told by email');
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(disconnectUserAppAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(disconnectUserAppAction).mock.calls[0], 'the call')[1];
    expect(formData.get('connection')).toBe(CONNECTION.id);
  });
});
