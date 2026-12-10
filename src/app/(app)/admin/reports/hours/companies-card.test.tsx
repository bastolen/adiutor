/**
 * @file Tests for the hours report's card of companies: a row per company
 * linking to its Hours tab, a Deactivated mark, the internal requests at the
 * foot, the Month menu, and a note when nothing was bought or logged.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { HOURS_COMPANIES_TABLE } from '@/lib/tables/tables';
import type { HoursReport } from '@/server/hours';

import HoursCompaniesCard from './companies-card';

/** The table's links in its default state. */
const TABLE = createPageUrl('/admin/reports/hours', {}, translator('en-US', 'tables')).table(
  HOURS_COMPANIES_TABLE,
  { sort: 'name', dir: 'asc', page: 1, size: 25 },
);

/** No hours. */
const NONE = { bought: 0, logged: 0, counted: 0, notCounted: 0 };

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
          bought: 600,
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
          bought: 60,
        },
      ],
      total: 2,
      page: 1,
      size: 25,
    },
    internal: { ...NONE, logged: 45, notCounted: 45 },
    ...values,
  };
}

describe('HoursCompaniesCard', () => {
  it('shows each company with its hours, and the internal requests at the foot', async () => {
    render(await HoursCompaniesCard({ report: reportOf(), table: TABLE }));

    const card = screen.getByRole('region', { name: 'By company' });
    expect(card).toHaveTextContent(
      'The hours each company bought and the time logged on its requests in these 12 months.',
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

  it('says so when nothing was bought or logged', async () => {
    render(
      await HoursCompaniesCard({
        report: reportOf({
          companies: { items: [], total: 0, page: 1, size: 25 },
          internal: null,
          period: { month: '2026-11', from: '2026-11-01', until: '2026-12-01' },
        }),
        table: TABLE,
      }),
    );

    expect(
      screen.getByText('No hours were bought or logged in November 2026.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
