/**
 * @file Tests for the Apps card on the Security page: the connected apps with
 * what they may do, when they end and when they were last used, the empty
 * state, and disconnecting asks first.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import { disconnectAppAction } from './actions';
import AppsCard from './apps-card';

vi.mock('./actions', () => ({ disconnectAppAction: vi.fn() }));

afterEach(() => {
  vi.mocked(disconnectAppAction).mockReset();
});

/** A connection of "Adiutor Sync" that reads only and ends on a date. */
const CONNECTION = {
  id: '01890a5d-ac96-774b-bcce-b302099a8057',
  appName: 'Adiutor Sync',
  company: null,
  changes: false,
  createdAt: new Date('2027-01-05T12:00:00Z'),
  expiresAt: new Date('2027-04-05T12:00:00Z'),
  lastUsedAt: new Date('2027-02-01T12:00:00Z'),
};

describe('AppsCard', () => {
  it('lists the connected apps, or says how apps connect', () => {
    const { rerender } = render(<AppsCard connections={[CONNECTION]} />);
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent('Adiutor Sync');
    expect(row).toHaveTextContent('Reads');
    expect(row).not.toHaveTextContent('Reads and writes');
    expect(row).toHaveTextContent('Connected');
    expect(row).toHaveTextContent('Ends');
    expect(row).toHaveTextContent('Last used');
    expect(row).not.toHaveTextContent('own app');
    expect(screen.getByText(/after 90 days without use/)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Disconnect Adiutor Sync' })).toBeEnabled();

    rerender(<AppsCard connections={[{ ...CONNECTION, changes: true, expiresAt: null }]} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('Reads and writes');
    expect(screen.getByRole('listitem')).toHaveTextContent('Until you disconnect it');

    rerender(<AppsCard connections={[{ ...CONNECTION, company: 'Adiutor Tests' }]} />);
    expect(screen.getByRole('listitem')).toHaveTextContent('Adiutor Tests’s own app');

    rerender(<AppsCard connections={[]} />);
    expect(screen.getByText(/No apps are connected/)).toHaveTextContent(
      'asks to connect from the app itself',
    );
  });

  it('asks before it disconnects an app', async () => {
    vi.mocked(disconnectAppAction).mockResolvedValue({ ok: true, message: 'Done.' });
    const user = userEvent.setup();
    render(<AppsCard connections={[CONNECTION]} />);

    await user.click(screen.getByRole('button', { name: 'Disconnect Adiutor Sync' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Disconnect Adiutor Sync?' });
    expect(disconnectAppAction).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(disconnectAppAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(disconnectAppAction).mock.calls[0], 'the call')[1];
    expect(formData.get('connection')).toBe(CONNECTION.id);
  });
});
