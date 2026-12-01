/**
 * @file Tests for the card of SLAs on the Requests tab of Settings.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import SlasCard from './slas-card';

vi.mock('./actions', () => ({
  addSlaAction: vi.fn(),
  updateSlaAction: vi.fn(),
  archiveSlaAction: vi.fn(),
  restoreSlaAction: vi.fn(),
}));

/** Two request types. */
const TYPES = [
  { key: 'hotfix', name: 'Hotfix', archived: false },
  { key: 'bug', name: 'Bug', archived: false },
];

describe('SlasCard', () => {
  it('lists each SLA with how many types it has times for, and its controls', () => {
    render(
      <SlasCard
        slas={[
          {
            id: '019abcde-0000-7000-8000-000000000001',
            name: 'Priority',
            archived: false,
            targets: [
              {
                type: 'hotfix',
                counting: 'all_days',
                responseMinutes: 30,
                resolutionMinutes: null,
              },
            ],
            companies: 2,
          },
          {
            id: '019abcde-0000-7000-8000-000000000002',
            name: 'Old',
            archived: true,
            targets: [],
            companies: 0,
          },
        ]}
        types={TYPES}
      />,
    );

    const card = screen.getByRole('region', { name: 'SLAs' });
    expect(within(card).getByRole('button', { name: 'Add SLA' })).toBeInTheDocument();
    const items = within(within(card).getByRole('list', { name: 'SLAs' })).getAllByRole('listitem');
    expect(items.map((item) => item.querySelector('div')?.textContent)).toEqual([
      'PriorityTimes for 1 request typeGiven to 2 companies',
      'OldArchivedNo times yetNot given to any company',
    ]);
    expect(within(card).getByRole('button', { name: 'Edit Priority' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Archive Priority' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Edit Old' })).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Restore Old' })).toBeInTheDocument();
    expect(within(card).queryByRole('button', { name: 'Archive Old' })).not.toBeInTheDocument();
  });

  it('says there are none yet', () => {
    render(<SlasCard slas={[]} types={TYPES} />);

    expect(screen.getByText('No SLAs yet')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
