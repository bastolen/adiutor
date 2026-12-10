/**
 * @file Tests for the hours report's card of balances: what each company
 * has left or is over, marked Low or Used up, Not started before its first
 * bundle, the hours that start later, the download for those who keep
 * reserved hours, even without a bundle, and a note then.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { HOURS_BALANCES_TABLE } from '@/lib/tables/tables';
import type { HoursBalanceRow } from '@/server/hours';

import HoursBalancesCard, { BUNDLES_FILE_PATH } from './balances-card';

/** The table's links in its default state. */
const TABLE = createPageUrl('/admin/reports/hours', {}, translator('en-US', 'tables')).table(
  HOURS_BALANCES_TABLE,
  { sort: 'left', dir: 'asc', page: 1, size: 25 },
);

/**
 * A company's balance.
 *
 * @param values - What differs from an hour left.
 * @returns The row.
 */
function balanceOf(values: Partial<HoursBalanceRow>): HoursBalanceRow {
  return {
    id: 'alpha',
    name: 'Adiutor Tests Alpha',
    slug: 'adiutor-tests-alpha',
    deactivated: false,
    started: true,
    left: 60,
    upcoming: 0,
    level: 'low',
    ...values,
  };
}

describe('HoursBalancesCard', () => {
  it('shows what each company has left, over or not started, with its mark', async () => {
    render(
      await HoursBalancesCard({
        report: {
          lowMinutes: 120,
          mayExport: true,
          balances: {
            items: [
              balanceOf({ id: 'gamma', name: 'Adiutor Tests Gamma', left: -45, level: 'usedUp' }),
              balanceOf({}),
              balanceOf({
                id: 'beta',
                name: 'Adiutor Tests Beta',
                left: 300,
                upcoming: 600,
                level: 'enough',
                deactivated: true,
              }),
              balanceOf({
                id: 'delta',
                name: 'Adiutor Tests Delta',
                started: false,
                left: 0,
                upcoming: 120,
                level: 'none',
              }),
            ],
            total: 4,
            page: 1,
            size: 25,
          },
        },
        table: TABLE,
      }),
    );

    const card = screen.getByRole('region', { name: 'Reserved hours left' });
    expect(card).toHaveTextContent('Low means less than 2 h left.');
    const table = within(card).getByRole('table', {
      name: 'Reserved hours left by company, sorted by Left, lowest first',
    });
    const [, gamma, alpha, beta, delta] = within(table).getAllByRole('row');
    expect(gamma).toHaveTextContent('45 min over');
    expect(gamma).toHaveTextContent('Used up');
    expect(alpha).toHaveTextContent('1 hLow');
    expect(within(alpha ?? document.body).getByRole('link')).toHaveAttribute(
      'href',
      '/companies/adiutor-tests-alpha/hours',
    );
    expect(beta).toHaveTextContent('5 h10 h');
    expect(beta).toHaveTextContent('Deactivated');
    expect(delta).toHaveTextContent('Not started2 h');
    expect(alpha).toHaveTextContent('None');

    const download = screen.getByRole('link', { name: 'Download every bundle as a CSV file' });
    expect(download).toHaveAttribute('href', BUNDLES_FILE_PATH);
  });

  it('draws what the companies on the page have left, with what’s over in its own colour', async () => {
    const { unmount } = render(
      await HoursBalancesCard({
        report: {
          lowMinutes: 120,
          mayExport: false,
          balances: {
            items: [
              balanceOf({ id: 'gamma', name: 'Adiutor Tests Gamma', left: -45, level: 'usedUp' }),
              balanceOf({}),
              balanceOf({
                id: 'delta',
                name: 'Adiutor Tests Delta',
                started: false,
                left: 0,
                upcoming: 120,
                level: 'none',
              }),
            ],
            total: 3,
            page: 1,
            size: 25,
          },
        },
        table: TABLE,
      }),
    );

    expect(
      screen.getByRole('application', {
        name: 'The reserved hours each company on this page has left, or is over, once its bundles have started. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveTextContent('LeftOver');
    // A company whose bundles haven't started has no bar: only the table names it.
    expect(screen.getByRole('application')).toHaveTextContent(/Gamma/);
    expect(screen.getByRole('application')).not.toHaveTextContent(/Delta/);
    expect(screen.getByRole('table')).toHaveTextContent(/Delta/);
    unmount();

    // Nobody over: one series, so no legend; nobody started: no graph.
    const { unmount: unmountLeft } = render(
      await HoursBalancesCard({
        report: {
          lowMinutes: 120,
          mayExport: false,
          balances: { items: [balanceOf({})], total: 1, page: 1, size: 25 },
        },
        table: TABLE,
      }),
    );
    expect(screen.getByRole('application')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    unmountLeft();

    render(
      await HoursBalancesCard({
        report: {
          lowMinutes: 120,
          mayExport: false,
          balances: {
            items: [balanceOf({ started: false, left: 0, upcoming: 120, level: 'none' })],
            total: 1,
            page: 1,
            size: 25,
          },
        },
        table: TABLE,
      }),
    );
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('says so without any bundle, and still offers the file, which holds removed bundles too', async () => {
    render(
      await HoursBalancesCard({
        report: {
          lowMinutes: 120,
          mayExport: true,
          balances: { items: [], total: 0, page: 1, size: 25 },
        },
        table: TABLE,
      }),
    );

    expect(screen.getByText(/No company has a bundle yet/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Download every bundle as a CSV file' }),
    ).toHaveAttribute('href', BUNDLES_FILE_PATH);
  });
});
