/**
 * @file Tests for the hours report's card of months: a row per month with
 * the hours reserved, logged, counted and not counted, and a dash that's read
 * as "None" for no time.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import HoursMonthsCard from './months-card';

/** No hours. */
const NONE = { reserved: 0, logged: 0, counted: 0, notCounted: 0 };

describe('HoursMonthsCard', () => {
  it('shows each month with its hours, and a dash for none', async () => {
    render(
      await HoursMonthsCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [
            { month: '2026-12', reserved: 600, logged: 105, counted: 75, notCounted: 30 },
            { month: '2026-11', ...NONE },
          ],
        },
      }),
    );

    expect(screen.getByRole('region', { name: 'By month' })).toHaveTextContent(
      'across every company and internal request, this month and the 11 before, by the days of Europe/Amsterdam.',
    );
    expect(
      within(screen.getByRole('group'))
        .getAllByRole('listitem')
        .map((rule) => rule.textContent),
    ).toEqual([
      'Reserved hours count in the month their bundle starts.',
      "Time counts in the month it was worked, as it's rounded.",
      'Removed time and removed bundles count for nothing.',
    ]);
    const table = screen.getByRole('table', { name: 'Hours by month' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Month', 'Reserved', 'Logged', 'Counted', 'Not counted']);
    const [, december, november] = within(table).getAllByRole('row');
    expect(
      within(december ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['December 2026', '10 h', '1 h 45 min', '1 h 15 min', '30 min']);
    expect(
      within(november ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['November 2026', '—None', '—None', '—None', '—None']);
  });

  it('draws the months above the table, with a legend, and no graph when there’s nothing to draw', async () => {
    const { unmount } = render(
      await HoursMonthsCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [{ month: '2026-12', reserved: 600, logged: 105, counted: 75, notCounted: 30 }],
        },
      }),
    );

    expect(
      screen.getByRole('application', {
        name: /^Hours reserved and time logged per month.*The table below has the numbers\.$/,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('list').at(-1)).toHaveTextContent('ReservedCountedNot counted');
    unmount();

    render(
      await HoursMonthsCard({
        report: { timeZone: 'Europe/Amsterdam', months: [{ month: '2026-12', ...NONE }] },
      }),
    );
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });
});
