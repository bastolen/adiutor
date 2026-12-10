/**
 * @file Tests for the Requests report's card of totals: a row per request
 * type, a row per company linking to its requests with a Deactivated mark,
 * the internal requests at the companies' foot, the Month and Sort menus,
 * the types alone while the report covers one company, and a note when
 * there's nothing to count.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import translator from '@/lib/i18n/translator';
import { createPageUrl } from '@/lib/tables/page-url';
import { REQUESTS_COMPANIES_TABLE } from '@/lib/tables/tables';
import type { RequestsReport } from '@/server/reports';

import RequestsTotalsCard from './totals-card';

/** The table's links in its default state. */
const TABLE = createPageUrl('/admin/reports/requests', {}, translator('en-US', 'tables')).table(
  REQUESTS_COMPANIES_TABLE,
  { sort: 'name', dir: 'asc', page: 1, size: 25 },
);

/** Nothing counted. */
const NONE = {
  raised: 0,
  solved: 0,
  cancelled: 0,
  reopened: 0,
  openAtEnd: 0,
  firstResponse: null,
  solution: null,
};

/**
 * The part of a report the card shows: two types, two companies and the
 * internal requests in the 12 months.
 *
 * @param values - What differs.
 * @returns The report.
 */
function reportOf(
  values: Partial<RequestsReport> = {},
): Parameters<typeof RequestsTotalsCard>[0]['report'] {
  return {
    months: [
      { month: '2026-12', ...NONE },
      { month: '2026-11', ...NONE },
    ],
    period: { month: null, from: '2026-01-01', until: '2027-01-01' },
    types: [
      {
        key: 'bug',
        name: 'Bug',
        raised: 5,
        solved: 3,
        cancelled: 1,
        reopened: 1,
        openAtEnd: 2,
        firstResponse: 150,
        solution: 1500,
      },
      { key: 'support', name: 'Support', ...NONE, openAtEnd: 1 },
    ],
    companies: {
      items: [
        {
          id: 'alpha',
          name: 'Adiutor Tests Alpha',
          slug: 'adiutor-tests-alpha',
          deactivated: false,
          raised: 4,
          solved: 3,
          cancelled: 0,
          reopened: 1,
          openAtEnd: 2,
          firstResponse: 45,
          solution: null,
        },
        {
          id: 'beta',
          name: 'Adiutor Tests Beta',
          slug: 'adiutor-tests-beta',
          deactivated: true,
          ...NONE,
          cancelled: 1,
        },
      ],
      total: 2,
      page: 1,
      size: 25,
    },
    internal: { ...NONE, raised: 1, openAtEnd: 1 },
    ...values,
  };
}

describe('RequestsTotalsCard', () => {
  it('shows each type and each company, and the internal requests at the foot', async () => {
    render(await RequestsTotalsCard({ report: reportOf(), table: TABLE }));

    const card = screen.getByRole('region', { name: 'Totals' });
    expect(card).toHaveTextContent(
      'The requests of each type and each company in these 12 months, how many are open now, and their median response and solution times.',
    );
    const types = within(card).getByRole('table', { name: 'Requests by type' });
    const [, bug, support] = within(types).getAllByRole('row');
    expect(
      within(bug ?? document.body)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['Bug', '5', '3', '1', '1', '2', '2 h 30 min', '25 h']);
    expect(support).toHaveTextContent('Support—None—None—None—None1—None—None');

    const companies = within(card).getByRole('table', {
      name: 'Requests by company, sorted by Company, A to Z',
    });
    const [, alpha, beta, internal] = within(companies).getAllByRole('row');
    expect(within(alpha ?? document.body).getByRole('link')).toHaveAttribute(
      'href',
      '/companies/adiutor-tests-alpha',
    );
    expect(beta).toHaveTextContent('Deactivated');
    expect(alpha).toHaveTextContent(/45 min—None$/);
    expect(internal).toHaveTextContent('Internal requests1—None—None—None1—None—None');
  });

  it('offers the 12 months and each month in the Month menu, and sorts the companies', async () => {
    render(await RequestsTotalsCard({ report: reportOf(), table: TABLE }));

    expect(screen.getByRole('button', { name: /Month/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sort companies: Company, A to Z' }),
    ).toBeInTheDocument();
  });

  it('shows the types alone while the report covers one company', async () => {
    render(
      await RequestsTotalsCard({
        report: reportOf({
          companies: null,
          internal: null,
          period: { month: '2026-11', from: '2026-11-01', until: '2026-12-01' },
        }),
        table: TABLE,
      }),
    );

    expect(screen.getByRole('region', { name: 'Totals' })).toHaveTextContent(
      'The requests of each type in November 2026, how many were open at its end, and their median response and solution times.',
    );
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Sort/ })).not.toBeInTheDocument();
  });

  it('says so when there’s nothing to count', async () => {
    render(
      await RequestsTotalsCard({
        report: reportOf({
          types: [],
          companies: { items: [], total: 0, page: 1, size: 25 },
          internal: null,
        }),
        table: TABLE,
      }),
    );

    expect(
      screen.getByText('No request was raised or closed in these 12 months, and none is open.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
