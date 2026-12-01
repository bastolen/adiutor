/**
 * @file Tests for the table: named by its caption, and a wide one's scroll
 * area a region the keyboard reaches.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Table, Td, Th, Tr } from './table';

/**
 * Renders a table with one header and one cell.
 *
 * @param wide - Whether it's a wide one.
 */
function renderTable(wide: boolean) {
  render(
    <Table caption="Deadlines by month" wide={wide}>
      <thead>
        <tr>
          <Th>Month</Th>
        </tr>
      </thead>
      <tbody>
        <Tr>
          <Td>November 2026</Td>
        </Tr>
      </tbody>
    </Table>,
  );
}

describe('Table', () => {
  it('is named by its caption, and its scroll area takes no focus', () => {
    renderTable(false);

    expect(screen.getByRole('table', { name: 'Deadlines by month' })).toBeInTheDocument();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('makes a wide table’s scroll area a region the keyboard reaches, named by the caption', () => {
    renderTable(true);

    const region = screen.getByRole('region', { name: 'Deadlines by month' });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toContainElement(screen.getByRole('table'));
  });
});
