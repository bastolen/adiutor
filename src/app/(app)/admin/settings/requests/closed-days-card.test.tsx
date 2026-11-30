/**
 * @file Tests for the card of closed days on the Requests tab of Settings,
 * and the dialog that adds one.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import translator from '@/lib/i18n/translator';
import { SLA_CLOSED_DAY_NAME_MAX_LENGTH } from '@/lib/input-rules';
import { createPageUrl } from '@/lib/tables/page-url';
import { SLA_CLOSED_DAYS_TABLE } from '@/lib/tables/tables';

import { addClosedDayAction } from './actions';
import ClosedDaysCard from './closed-days-card';

vi.mock('./actions', () => ({ addClosedDayAction: vi.fn(), removeClosedDayAction: vi.fn() }));

/** The table's links in its default state. */
const TABLE = createPageUrl('/admin/settings/requests', {}, translator('en-US', 'tables')).table(
  SLA_CLOSED_DAYS_TABLE,
  { sort: 'date', dir: 'desc', page: 1, size: 25 },
);

describe('ClosedDaysCard', () => {
  it('lists each closed day with its weekday and name, and Remove', () => {
    render(
      <ClosedDaysCard
        days={{
          items: [
            { id: '019abcde-0000-7000-8000-000000000002', day: '2026-12-26', name: 'Boxing Day' },
            {
              id: '019abcde-0000-7000-8000-000000000001',
              day: '2026-12-25',
              name: 'Christmas Day',
            },
          ],
          total: 2,
          page: 1,
          size: 25,
        }}
        table={TABLE}
      />,
    );

    const card = screen.getByRole('region', { name: 'Closed days' });
    const rows = within(card).getAllByRole('row').slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      'Sat, Dec 26, 2026Boxing DayRemove',
      'Fri, Dec 25, 2026Christmas DayRemove',
    ]);
    expect(
      within(card).getByRole('button', { name: 'Remove Christmas Day, Fri, Dec 25, 2026' }),
    ).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Add closed day' })).toBeInTheDocument();
  });

  it('says there are none, still offering to add one', () => {
    render(<ClosedDaysCard days={{ items: [], total: 0, page: 1, size: 25 }} table={TABLE} />);

    expect(screen.getByText('No closed days')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add closed day' })).toBeInTheDocument();
  });

  it('adds a closed day with its date and name', async () => {
    vi.mocked(addClosedDayAction).mockResolvedValue({ ok: true, message: 'Closed day added.' });
    const user = userEvent.setup();
    render(<ClosedDaysCard days={{ items: [], total: 0, page: 1, size: 25 }} table={TABLE} />);

    await user.click(screen.getByRole('button', { name: 'Add closed day' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a closed day' });
    await user.type(within(dialog).getByLabelText('Date'), '2026-12-25');
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveAttribute('maxlength', String(SLA_CLOSED_DAY_NAME_MAX_LENGTH));
    await user.type(name, 'Christmas Day');
    await user.click(within(dialog).getByRole('button', { name: 'Add day' }));

    await waitFor(() => expect(addClosedDayAction).toHaveBeenCalledOnce());
    const [, formData] = defined(vi.mocked(addClosedDayAction).mock.calls.at(-1), 'the call');
    expect(Object.fromEntries(formData)).toEqual({ day: '2026-12-25', name: 'Christmas Day' });
  });
});
