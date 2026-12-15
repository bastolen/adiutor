/**
 * @file Tests for the Requests report's card of response and solution times:
 * a row per month with the median first response and solution in hours and
 * minutes, a dash that's read as "None" for no time, and the line graph of
 * both above the table while there's any time to draw.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NO_TIMES } from '@/lib/reports';

import RequestsTimesCard from './times-card';

/** Counts of nothing, which the card doesn't show. */
const COUNTS = { raised: 0, solved: 0, cancelled: 0, reopened: 0, openAtEnd: 0 };

describe('RequestsTimesCard', () => {
  it('shows each month’s times in hours and minutes, and a dash for none', async () => {
    render(
      await RequestsTimesCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [
            { month: '2026-12', ...COUNTS, firstResponse: 45, solution: 26 * 60 + 5 },
            { month: '2026-11', ...COUNTS, firstResponse: 120, solution: null },
            { month: '2026-10', ...COUNTS, ...NO_TIMES },
          ],
        },
      }),
    );

    const card = screen.getByRole('region', { name: 'Response and solution times' });
    expect(card).toHaveTextContent(
      "The median time to the staff's first reply and to the first solution, by the month of that reply or solution (Europe/Amsterdam).",
    );
    expect(
      within(screen.getByRole('group'))
        .getAllByRole('listitem')
        .map((rule) => rule.textContent),
    ).toEqual([
      'Both times start when the request is raised and run day and night, weekends and closed days too.',
      'First response counts only requests raised by or for someone at a company.',
      "Solution counts the first time a request was solved: one that's reopened and solved again keeps its first time.",
    ]);
    const table = within(card).getByRole('table', { name: 'Response and solution times by month' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Month', 'First response', 'Solution']);
    const [, december, november, october] = within(table).getAllByRole('row');
    expect(
      within(december ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['December 2026', '45 min', '26 h 5 min']);
    expect(november).toHaveTextContent('November 20262 h—None');
    expect(october).toHaveTextContent('October 2026—None—None');
  });

  it('draws both times as lines above the table, and no graph without any time', async () => {
    const { unmount } = render(
      await RequestsTimesCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [
            { month: '2026-12', ...COUNTS, firstResponse: 90, solution: 600 },
            { month: '2026-11', ...COUNTS, ...NO_TIMES },
          ],
        },
      }),
    );

    expect(
      screen.getByRole('application', {
        name: 'The median time to the first response and to the solution per month, in hours. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('list').at(-1)).toHaveTextContent('First responseSolution');
    unmount();

    render(
      await RequestsTimesCard({
        report: {
          timeZone: 'Europe/Amsterdam',
          months: [{ month: '2026-12', ...COUNTS, ...NO_TIMES }],
        },
      }),
    );
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
});
