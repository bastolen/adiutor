/**
 * @file Tests for the SLA report card: a row per month and per type with the
 * met, missed and share met in time of each deadline; numbers above zero as
 * links to the requests they count, named in full; a dash for a share
 * without deadlines; and a note when no type has any.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ReportRow, SlaReport } from '@/server/slas';

import SlaReportCard from './sla-report';

/** A row without deadlines. */
const NONE: ReportRow = { response: { met: 0, missed: 0 }, resolution: { met: 0, missed: 0 } };

/**
 * A report: three met and one missed response in November 2026, nothing else.
 *
 * @param values - What differs.
 * @returns The report.
 */
function reportOf(values: Partial<SlaReport> = {}): SlaReport {
  return {
    company: null,
    type: null,
    timeZone: 'Europe/Amsterdam',
    months: [
      { month: '2026-12', ...NONE },
      { month: '2026-11', ...NONE, response: { met: 3, missed: 1 } },
    ],
    types: [{ key: 'bug', name: 'Bug', ...NONE, response: { met: 3, missed: 1 } }],
    ...values,
  };
}

/**
 * Renders the card, which is an async server component.
 *
 * @param props - Its props.
 */
async function renderCard(props: Parameters<typeof SlaReportCard>[0]) {
  render(await SlaReportCard(props));
}

describe('SlaReportCard', () => {
  it('draws response and resolution side by side, with one legend, and no graphs without deadlines', async () => {
    await renderCard({ id: 'sla-report', report: reportOf(), listPath: '/requests' });

    expect(screen.getByRole('heading', { name: 'Response' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Resolution' })).toBeInTheDocument();
    expect(
      screen.getByRole('application', {
        name: 'Response deadlines met and missed per month. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('application', {
        name: 'Resolution deadlines met and missed per month. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    // The rules, then the one legend.
    expect(screen.getAllByRole('list')).toHaveLength(2);
    expect(screen.getAllByRole('list').at(-1)).toHaveTextContent('MetMissed');
  });

  it('says in a sentence what it counts, with the rules behind "How this is counted"', async () => {
    await renderCard({ id: 'sla-report', report: reportOf(), listPath: '/requests' });

    const card = screen.getByRole('region', { name: 'Deadlines met and missed' });
    expect(card).toHaveTextContent(
      'Response and resolution deadlines, this month and the 11 before, by the days of Europe/Amsterdam.',
    );
    const rules = within(card).getByRole('group');
    expect(within(rules).getByText('How this is counted')).toBeVisible();
    expect(
      within(rules)
        .getAllByRole('listitem')
        .map((rule) => rule.textContent),
    ).toEqual([
      'A met deadline counts in the month its request was answered or first closed.',
      'A missed deadline counts in the month it passed, also while its request is still open.',
      'A deadline that ended without being met or missed counts for neither.',
      'Met in time is the share met of all deadlines met and missed.',
    ]);
  });

  it('draws no graphs when no deadline was met or missed', async () => {
    await renderCard({
      id: 'sla-report',
      report: reportOf({ months: [{ month: '2026-12', ...NONE }], types: [] }),
      listPath: '/requests',
    });

    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('shows each month with what was met and missed, and the share met in time', async () => {
    await renderCard({
      id: 'sla-report',
      report: reportOf(),
      listPath: '/companies/adiutor-tests',
    });

    const months = screen.getByRole('table', { name: 'Deadlines by month' });
    const [, , december, november] = within(months).getAllByRole('row');
    expect(december).toHaveTextContent('December 2026');
    expect(within(december ?? document.body).getAllByText('No deadlines')).toHaveLength(2);
    expect(november).toHaveTextContent('November 2026');
    expect(november).toHaveTextContent('75%');
    const missed = within(november ?? document.body).getByRole('link', {
      name: '1 response deadline missed in November 2026: show the request',
    });
    expect(missed).toHaveAttribute(
      'href',
      '/companies/adiutor-tests?status=all&outcome=response-missed&month=2026-11',
    );
  });

  it('links a type’s totals to its requests, with what every link carries', async () => {
    await renderCard({
      id: 'staff-report',
      report: reportOf({ type: 'bug' }),
      listPath: '/requests',
      listParams: { company: 'adiutor-tests' },
    });

    const types = screen.getByRole('table', { name: 'Totals by request type' });
    expect(
      within(types).getByRole('link', {
        name: '3 response deadlines met (Bug): show the requests',
      }),
    ).toHaveAttribute(
      'href',
      '/requests?status=all&company=adiutor-tests&type=bug&outcome=response-met',
    );
  });

  it('says so when no type has a deadline met or missed', async () => {
    await renderCard({ id: 'sla-report', report: reportOf({ types: [] }), listPath: '/requests' });

    expect(screen.getByText('No deadline was met or missed in these months.')).toBeInTheDocument();
    expect(screen.queryByRole('table', { name: 'Totals by request type' })).not.toBeInTheDocument();
  });
});
