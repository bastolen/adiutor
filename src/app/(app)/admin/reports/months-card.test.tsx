/**
 * @file Tests for the Requests report's card of months: a row per month with
 * the requests raised, solved, cancelled, reopened and open at its end, a
 * dash that's read as "None" for no requests, the menus next to the
 * heading, and the two graphs above the table while there's anything to draw.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NO_TIMES } from '@/lib/reports';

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
              ...NO_TIMES,
              raised: 1200,
              solved: 4,
              cancelled: 1,
              reopened: 2,
              openAtEnd: 1203,
            },
            {
              month: '2026-11',
              ...NO_TIMES,
              raised: 0,
              solved: 0,
              cancelled: 0,
              reopened: 0,
              openAtEnd: 0,
            },
          ],
        },
        filters: <button type="button">Company</button>,
      }),
    );

    const card = screen.getByRole('region', { name: 'By month' });
    expect(card).toHaveTextContent('by the days of the default time zone (Europe/Amsterdam)');
    expect(within(card).getByRole('button', { name: 'Company' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('group'))
        .getAllByRole('listitem')
        .map((rule) => rule.textContent),
    ).toEqual([
      'Solved and Cancelled count requests that were still being worked on.',
      'A change between Done and Cancelled counts for neither.',
      "Reopened counts a change from Done or Cancelled back to a status that's worked on.",
      'A request merged into another counts as cancelled.',
      'A request counts under the type it has now.',
      "Open at the end is what was open at the month's start, plus raised and reopened, less solved and cancelled.",
    ]);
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

  it('draws the months above the table, two graphs side by side, and none when there’s nothing to draw', async () => {
    const none = { raised: 0, solved: 0, cancelled: 0, reopened: 0 };
    const { unmount } = render(
      await RequestsMonthsCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [
            { month: '2026-12', ...NO_TIMES, ...none, openAtEnd: 3 },
            {
              month: '2026-11',
              ...NO_TIMES,
              raised: 4,
              solved: 2,
              cancelled: 1,
              reopened: 0,
              openAtEnd: 3,
            },
          ],
        },
      }),
    );

    expect(screen.getByRole('heading', { name: 'Raised and closed' })).toBeInTheDocument();
    expect(
      screen.getByRole('application', {
        name: 'Requests raised and closed per month, solved and cancelled together. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('list').at(-1)).toHaveTextContent('RaisedClosed');
    expect(screen.getByRole('heading', { name: "Open at each month's end" })).toBeInTheDocument();
    expect(
      screen.getByRole('application', {
        name: 'Requests open at the end of each month. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    unmount();

    render(
      await RequestsMonthsCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [{ month: '2026-12', ...NO_TIMES, ...none, openAtEnd: 0 }],
        },
      }),
    );
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });
});
