/**
 * @file Tests for the Requests report's Ratings card (decision 0079): the
 * average and count per month and per type, the line graph of the average
 * above the table, the latest ratings with their comments and links, and
 * what it says without any rating.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import RequestsRatingsCard from './ratings-card';

describe('RequestsRatingsCard', () => {
  it('shows the average and count per month and type, and the latest ratings', async () => {
    render(
      await RequestsRatingsCard({
        timeZone: 'Europe/Amsterdam',
        ratings: {
          months: [
            { month: '2026-12', average: 11 / 3, count: 3 },
            { month: '2026-11', average: null, count: 0 },
          ],
          types: [{ key: 'bug', name: 'Bug', average: 4, count: 2 }],
          latest: [
            {
              reference: 'AD-142',
              title: 'The printer is broken',
              companyName: 'Adiutor Tests',
              stars: 4,
              comment: 'Quick and clear.',
              by: 'Casey Client',
              ratedAt: new Date('2026-12-08T10:00:00Z'),
            },
          ],
        },
      }),
    );

    const card = screen.getByRole('region', { name: 'Ratings' });
    expect(card).toHaveTextContent(
      'by the month each rating was given or last changed (Europe/Amsterdam).',
    );
    expect(
      screen.getByRole('application', {
        name: 'The average rating per month, out of 5 stars. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    const months = within(card).getByRole('table', { name: 'Ratings by month' });
    const [, december, november] = within(months).getAllByRole('row');
    expect(
      within(december ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['December 2026', '3.7', '3']);
    expect(november).toHaveTextContent('November 2026None0');
    expect(within(card).getByRole('table', { name: 'Ratings by type' })).toHaveTextContent('Bug42');
    const latest = within(card).getByRole('region', { name: 'Latest ratings' });
    expect(within(latest).getByRole('img', { name: '4 of 5 stars' })).toBeInTheDocument();
    expect(
      within(latest).getByRole('link', { name: 'AD-142: The printer is broken' }),
    ).toHaveAttribute('href', '/requests/AD-142');
    expect(latest).toHaveTextContent('Quick and clear.');
    expect(latest).toHaveTextContent('Casey Client, Adiutor Tests,');
  });

  it('says so when no company rated anything, without a graph', async () => {
    render(
      await RequestsRatingsCard({
        timeZone: 'Europe/Amsterdam',
        ratings: { months: [{ month: '2026-12', average: null, count: 0 }], types: [], latest: [] },
      }),
    );

    expect(screen.getByRole('region', { name: 'Ratings' })).toHaveTextContent(
      'No company rated a done request in these 12 months.',
    );
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
