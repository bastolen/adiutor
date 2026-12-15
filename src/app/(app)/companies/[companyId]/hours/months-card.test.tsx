/**
 * @file Tests for the card of months on a company's Hours tab: a graph
 * above a table with a row per month, the time that doesn't count only for
 * the staff, a dash that's read as "None" for no time, and a note instead
 * of both when the 12 months hold nothing.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { CompanyHoursMonth } from '@/server/hours';

import CompanyHoursMonthsCard from './months-card';

/** Two months as the staff read them: December with hours, November without. */
const STAFF_MONTHS: CompanyHoursMonth[] = [
  { month: '2026-12', reserved: 600, counted: 75, notCounted: 30 },
  { month: '2026-11', reserved: 0, counted: 0, notCounted: 0 },
];

/**
 * The text of each cell of a table's row.
 *
 * @param row - The row.
 * @returns The cells' text.
 */
const cells = (row: HTMLElement | undefined) =>
  within(row ?? document.body)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('CompanyHoursMonthsCard', () => {
  it('shows the staff each month with the time that counts and the time that doesn’t', async () => {
    render(
      await CompanyHoursMonthsCard({
        months: STAFF_MONTHS,
        audience: 'staff',
        company: 'Adiutor Tests',
      }),
    );

    expect(screen.getByRole('region', { name: 'By month' })).toHaveTextContent(
      'The hours reserved for Adiutor Tests and the time logged on its requests, this month and the 11 before.',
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
    expect(
      screen.getByRole('application', {
        name: /^Hours reserved for Adiutor Tests and time logged on its requests per month, the time that counts and the time that doesn't\. The table below has the numbers\.$/,
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('list').at(-1)).toHaveTextContent('ReservedCountedNot counted');
    const table = screen.getByRole('table', {
      name: 'Hours reserved for Adiutor Tests and time, by month',
    });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Month', 'Reserved', 'Counted', 'Not counted']);
    const [, december, november] = within(table).getAllByRole('row');
    expect(cells(december)).toEqual(['December 2026', '10 h', '1 h 15 min', '30 min']);
    expect(cells(november)).toEqual(['November 2026', '—None', '—None', '—None']);
  });

  it('shows the company’s Admins only the hours reserved and the time that counts', async () => {
    render(
      await CompanyHoursMonthsCard({
        months: [{ month: '2026-12', reserved: 600, counted: 75, notCounted: null }],
        audience: 'company',
        company: 'Adiutor Tests',
      }),
    );

    expect(
      screen.getByRole('application', {
        name: 'Hours reserved for Adiutor Tests and time counted on its requests per month. The table below has the numbers.',
      }),
    ).toBeInTheDocument();
    // Rounding and what was removed are the staff's to know.
    expect(
      within(screen.getByRole('group'))
        .getAllByRole('listitem')
        .map((rule) => rule.textContent),
    ).toEqual([
      'Reserved hours count in the month their bundle starts.',
      'Time counts in the month it was worked.',
    ]);
    expect(screen.getAllByRole('list').at(-1)).toHaveTextContent('ReservedCounted');
    expect(screen.getByRole('region', { name: 'By month' })).not.toHaveTextContent('Not counted');
    const table = screen.getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Month', 'Reserved', 'Counted']);
    const [, december] = within(table).getAllByRole('row');
    expect(cells(december)).toEqual(['December 2026', '10 h', '1 h 15 min']);
  });

  it('says so instead of a graph and a table of dashes when the 12 months hold nothing', async () => {
    render(
      await CompanyHoursMonthsCard({
        months: [{ month: '2026-11', reserved: 0, counted: 0, notCounted: null }],
        audience: 'company',
        company: 'Adiutor Tests',
      }),
    );

    expect(screen.getByText('Nothing in these 12 months')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The hours reserved for Adiutor Tests and the time counted on its requests show here, month by month.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
