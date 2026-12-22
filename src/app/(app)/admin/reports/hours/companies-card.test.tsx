/**
 * @file Tests for the hours report's card of companies: a row per company
 * linking to its Hours tab, a Deactivated mark, the internal requests at the
 * foot, the Month menu, the download for those who keep reserved hours, and
 * a note when nothing was reserved or logged.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { HOURS_COMPANIES_TABLE } from '@/lib/tables/tables';
import type { HoursReport } from '@/server/hours';

import HoursCompaniesCard, { timeFilePath } from './companies-card';

/** The table's links in its default state. */
const TABLE = createPageUrl('/admin/reports/hours', {}, translator('en-US', 'tables')).table(
  HOURS_COMPANIES_TABLE,
  { sort: 'name', dir: 'asc', page: 1, size: 25 },
);

/** No hours. */
const NONE = { reserved: 0, logged: 0, counted: 0, notCounted: 0 };

/**
 * The part of a report the card shows: two companies and internal time in the 12 months.
 *
 * @param values - What differs.
 * @returns The report.
 */
function reportOf(
  values: Partial<HoursReport> = {},
): Parameters<typeof HoursCompaniesCard>[0]['report'] {
  return {
    months: [
      { month: '2026-12', ...NONE },
      { month: '2026-11', ...NONE },
    ],
    period: { month: null, from: '2026-01-01', until: '2027-01-01' },
    companies: {
      items: [
        {
          id: 'alpha',
          name: 'Adiutor Tests Alpha',
          slug: 'adiutor-tests-alpha',
          deactivated: false,
          reserved: 600,
          logged: 90,
          counted: 60,
          notCounted: 30,
        },
        {
          id: 'beta',
          name: 'Adiutor Tests Beta',
          slug: 'adiutor-tests-beta',
          deactivated: true,
          ...NONE,
          reserved: 60,
        },
      ],
      total: 2,
      page: 1,
      size: 25,
    },
    internal: { ...NONE, logged: 45, notCounted: 45 },
    deletedCompanies: null,
    mayExport: true,
    ...values,
  };
}

describe('HoursCompaniesCard', () => {
  it('shows the time of companies deleted for good in a row of its own, under internal requests', async () => {
    render(
      await HoursCompaniesCard({
        report: reportOf({ deletedCompanies: { ...NONE, logged: 30, counted: 30 } }),
        table: TABLE,
      }),
    );
    const table = screen.getByRole('table', { name: /^Hours by company/ });
    const rows = within(table).getAllByRole('row');
    expect(rows.at(-2)).toHaveTextContent('Internal requests');
    expect(rows.at(-1)).toHaveTextContent('Deleted companies');
    expect(rows.at(-1)).toHaveTextContent('30 min');
  });

  it('shows each company with its hours, and the internal requests at the foot', async () => {
    render(await HoursCompaniesCard({ report: reportOf(), table: TABLE }));

    const card = screen.getByRole('region', { name: 'By company' });
    expect(card).toHaveTextContent(
      'The hours reserved for each company and the time logged on its requests in these 12 months.',
    );
    const table = within(card).getByRole('table', {
      name: 'Hours by company, sorted by Company, A to Z',
    });
    const [, alpha, beta, internal] = within(table).getAllByRole('row');
    expect(within(alpha ?? document.body).getByRole('link')).toHaveAttribute(
      'href',
      '/companies/adiutor-tests-alpha/hours',
    );
    expect(alpha).toHaveTextContent('10 h1 h 30 min1 h30 min');
    expect(beta).toHaveTextContent('Deactivated');
    expect(internal).toHaveTextContent('Internal requests');
    expect(internal).toHaveTextContent('45 min');
  });

  it('offers the 12 months and each month in the Month menu', async () => {
    render(await HoursCompaniesCard({ report: reportOf(), table: TABLE }));

    expect(screen.getByRole('button', { name: /Month/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sort companies: Company, A to Z' }),
    ).toBeInTheDocument();
  });

  it('downloads the time of the period for those who keep reserved hours', async () => {
    const { unmount } = render(
      await HoursCompaniesCard({
        report: reportOf({
          period: { month: '2026-11', from: '2026-11-01', until: '2026-12-01' },
        }),
        table: TABLE,
      }),
    );

    const download = screen.getByRole('link', {
      name: 'Download the time of November 2026 as a CSV file',
    });
    expect(download).toHaveAttribute('href', '/admin/reports/hours/time?month=2026-11');
    expect(download).toHaveAttribute('download');
    unmount();

    render(await HoursCompaniesCard({ report: reportOf({ mayExport: false }), table: TABLE }));
    expect(screen.queryByRole('link', { name: /CSV/ })).not.toBeInTheDocument();
  });

  it('says so when nothing was reserved or logged, without a download', async () => {
    render(
      await HoursCompaniesCard({
        report: reportOf({
          companies: { items: [], total: 0, page: 1, size: 25 },
          internal: null,
          deletedCompanies: null,
          period: { month: '2026-11', from: '2026-11-01', until: '2026-12-01' },
        }),
        table: TABLE,
      }),
    );

    expect(
      screen.getByText('No hours were reserved or logged in November 2026.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /CSV/ })).not.toBeInTheDocument();
  });
});

describe('timeFilePath', () => {
  it('names the month, or none for the 12 months', () => {
    expect(timeFilePath(null)).toBe('/admin/reports/hours/time');
    expect(timeFilePath('2026-11')).toBe('/admin/reports/hours/time?month=2026-11');
  });
});
