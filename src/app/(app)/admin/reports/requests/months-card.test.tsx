/**
 * @file Tests for the Requests report's card of months: a row per month with
 * the requests raised, solved, cancelled, reopened and open at its end, a
 * dash that's read as "None" for no requests, and the menus next to the
 * heading.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import RequestsMonthsCard from './months-card';

describe('RequestsMonthsCard', () => {
  it('shows each month with its requests, and a dash for none', async () => {
    render(
      await RequestsMonthsCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [
            {
              month: '2026-12',
              raised: 1200,
              solved: 4,
              cancelled: 1,
              reopened: 2,
              openAtEnd: 1203,
            },
            { month: '2026-11', raised: 0, solved: 0, cancelled: 0, reopened: 0, openAtEnd: 0 },
          ],
        },
        filters: <button type="button">Company</button>,
      }),
    );

    const card = screen.getByRole('region', { name: 'By month' });
    expect(card).toHaveTextContent('by the days of the default time zone (Europe/Amsterdam)');
    expect(within(card).getByRole('button', { name: 'Company' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Requests by month' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Month', 'Raised', 'Solved', 'Cancelled', 'Reopened', 'Open at the end']);
    const [, december, november] = within(table).getAllByRole('row');
    expect(
      within(december ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['December 2026', '1,200', '4', '1', '2', '1,203']);
    expect(
      within(november ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['November 2026', '—None', '—None', '—None', '—None', '—None']);
  });
});
