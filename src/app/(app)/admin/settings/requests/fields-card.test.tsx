/**
 * @file Tests for the card of custom fields in Settings.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { RequestFieldView } from '@/server/requests';

import FieldsCard from './fields-card';

vi.mock('./actions', () => ({
  addFieldAction: vi.fn(),
  updateFieldAction: vi.fn(),
  moveFieldAction: vi.fn(),
  archiveFieldAction: vi.fn(),
  restoreFieldAction: vi.fn(),
}));

/** What every field below shares. */
const FIELD: RequestFieldView = {
  key: 'order_number',
  name: 'Order number',
  description: 'The number on your order.',
  kind: 'short_text',
  filledBy: 'company',
  required: true,
  multiple: false,
  placement: 'details',
  archived: false,
  options: [],
};

/** A required company field, a staff field and an archived choice, in their order. */
const FIELDS: RequestFieldView[] = [
  FIELD,
  {
    ...FIELD,
    key: 'root_cause',
    name: 'Root cause',
    description: '',
    kind: 'long_text',
    filledBy: 'staff',
    required: false,
    placement: 'card',
  },
  {
    ...FIELD,
    key: 'environment',
    name: 'Environment',
    description: '',
    kind: 'choice',
    required: false,
    archived: true,
    options: [{ key: 'production', name: 'Production', archived: false }],
  },
];

describe('FieldsCard', () => {
  it('lists the fields in their order, with their kind, who fills them in and their hint', () => {
    render(<FieldsCard fields={FIELDS} />);

    const card = screen.getByRole('region', { name: 'Fields' });
    expect(within(card).getByRole('button', { name: 'Add field' })).toBeInTheDocument();
    const items = within(card)
      .getByRole('list', { name: 'Fields' })
      .querySelectorAll(':scope > li');
    expect([...items].map((item) => item.querySelector('p')?.textContent)).toEqual([
      'Order numberShort textRequired',
      'Root causeLong textStaff only',
      'EnvironmentChoiceArchived',
    ]);
    expect(within(card).getByText('The number on your order.')).toBeInTheDocument();
  });

  it('offers Edit and moving for every field, Archive or Restore as fits', () => {
    render(<FieldsCard fields={FIELDS} />);

    expect(screen.getByRole('button', { name: 'Edit Environment' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move Order number up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Move Environment down' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Move Root cause up' })).not.toHaveAttribute(
      'aria-disabled',
    );
    expect(screen.getByRole('button', { name: 'Archive Order number' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive Environment' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore Environment' })).toBeInTheDocument();
  });

  it('says there are none yet, with Add field still there', () => {
    render(<FieldsCard fields={[]} />);

    const card = screen.getByRole('region', { name: 'Fields' });
    expect(within(card).getByText('No fields yet')).toBeInTheDocument();
    expect(within(card).queryByRole('list')).not.toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Add field' })).toBeInTheDocument();
  });
});
