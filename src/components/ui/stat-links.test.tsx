/**
 * @file Tests for the row of counts: an item with an address is a link
 * holding its number and name (read with a space between them), one without
 * is plain text whose number recedes in the muted colour, and the list is
 * named.
 */
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import StatLinks from './stat-links';

it('links the items that have an address and leaves the others as text', () => {
  render(
    <StatLinks
      label="Tasks per status"
      items={[
        { key: 'todo', value: '12', label: 'To do', href: '/projects/ABC?status=todo' },
        { key: 'done', value: '0', label: 'Done', href: null },
        { key: 'later', value: '3', label: 'Later' },
      ]}
    />,
  );
  expect(screen.getByRole('list', { name: 'Tasks per status' })).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(3);
  const link = screen.getByRole('link', { name: '12 To do' });
  expect(link).toHaveAttribute('href', '/projects/ABC?status=todo');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('Done')).toBeInTheDocument();
  expect(screen.getByText('12')).toHaveClass('text-foreground');
  expect(screen.getByText('0')).toHaveClass('text-muted-foreground');
});
