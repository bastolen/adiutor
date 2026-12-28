/**
 * @file Tests for the card with the people connected to a company's app: a
 * name links to the person's page only for the staff, someone without a name
 * still has a row, and disconnecting asks first, in other words for oneself.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { parseTableState } from '@/lib/tables/table-state';
import { APP_CONNECTIONS_TABLE } from '@/lib/tables/tables';
import type { AppConnection } from '@/server/oauth';

import disconnectFromAppAction from './actions';
import AppConnectionsCard from './connections-card';

vi.mock('./actions', () => ({ default: vi.fn() }));

afterEach(() => {
  vi.mocked(disconnectFromAppAction).mockReset();
});

/** Pat's connection, as a company's Admin sees it: without an ID. */
const CONNECTION: AppConnection = {
  id: 'connection-1',
  userId: null,
  you: false,
  name: 'Pat Colleague',
  scopes: ['read', 'write'],
  createdAt: new Date('2027-01-05T12:00:00Z'),
  expiresAt: null,
  lastUsedAt: new Date('2027-02-01T12:00:00Z'),
};

/**
 * Renders the card.
 *
 * @param items - The connections.
 */
function renderCard(items: AppConnection[]) {
  const state = parseTableState(APP_CONNECTIONS_TABLE, {});
  const url = createPageUrl(
    '/companies/adiutor-tests/apps/app-1',
    {},
    translator('en-US', 'tables'),
  );
  render(
    <AppConnectionsCard
      connections={{ items, total: items.length, page: 1, size: state.size }}
      table={url.table(APP_CONNECTIONS_TABLE, state)}
      company="adiutor-tests"
      app={{ id: 'app-1', name: 'Desk tool' }}
    />,
  );
}

describe('AppConnectionsCard', () => {
  it('links a name only for a reader who gets the person’s ID', () => {
    renderCard([
      CONNECTION,
      { ...CONNECTION, id: 'connection-2', userId: 'user-2', name: 'Sam Colleague' },
      {
        ...CONNECTION,
        id: 'connection-3',
        name: null,
        expiresAt: new Date('2027-04-05T12:00:00Z'),
      },
    ]);
    const rows = screen.getAllByRole('row').slice(1);
    const [pat, sam, unnamed] = rows.map((row) => within(row));
    expect(pat?.queryByRole('link')).not.toBeInTheDocument();
    expect(rows[0]).toHaveTextContent('Until disconnected');
    expect(sam?.getByRole('link', { name: 'Sam Colleague' })).toHaveAttribute(
      'href',
      '/admin/users/user-2',
    );
    expect(unnamed?.getByText('Someone without a name')).toBeInTheDocument();
    expect(rows[2]).toHaveTextContent('Ends');
  });

  it('asks before it disconnects someone, saying they’re told', async () => {
    vi.mocked(disconnectFromAppAction).mockResolvedValue({ ok: true, message: 'Done.' });
    const user = userEvent.setup();
    renderCard([CONNECTION]);

    await user.click(screen.getByRole('button', { name: 'Disconnect Pat Colleague' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Disconnect Pat Colleague?' });
    expect(dialog).toHaveTextContent('told by email');
    await user.click(within(dialog).getByRole('button', { name: 'Disconnect' }));

    await waitFor(() => expect(disconnectFromAppAction).toHaveBeenCalledTimes(1));
    const formData = defined(vi.mocked(disconnectFromAppAction).mock.calls[0], 'the call')[1];
    expect(Object.fromEntries(formData)).toMatchObject({
      company: 'adiutor-tests',
      app: 'app-1',
      connection: 'connection-1',
    });
  });

  it('promises no email for the reader’s own connection', async () => {
    const user = userEvent.setup();
    renderCard([{ ...CONNECTION, you: true }]);
    await user.click(screen.getByRole('button', { name: 'Disconnect Pat Colleague' }));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('can no longer act as you');
    expect(dialog).not.toHaveTextContent('email');
  });
});
