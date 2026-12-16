/**
 * @file Tests for the Members card of a project's Settings: with nobody left
 * to add, "Add member" stays reachable and points to the note that says why.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import MembersCard from './members-card';

vi.mock('./actions', () => ({ addMemberAction: vi.fn(), removeMemberAction: vi.fn() }));

/** The project the card is about. */
const PROJECT = { key: 'WR', name: 'Website relaunch', archived: false };

/** One staff member of the project. */
const MEMBERS = [{ id: 'user-1', name: 'Alex Admin', role: 'platform_admin' as const }];

describe('MembersCard', () => {
  it('keeps "Add member" reachable and says why it is off when everyone is added', () => {
    render(<MembersCard project={PROJECT} members={MEMBERS} choices={[]} canAddSelf={false} />);
    const add = screen.getByRole('button', { name: 'Add member' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).toHaveAccessibleDescription(
      'Everyone on the staff is a staff member of the project already.',
    );
  });

  it('shows no note while someone can still be added', () => {
    render(
      <MembersCard
        project={PROJECT}
        members={MEMBERS}
        choices={[{ id: 'user-2', name: 'Sam Support', email: 'support@adiutor.test' }]}
        canAddSelf={false}
      />,
    );
    expect(screen.getByRole('button', { name: 'Add member' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.queryByText(/already/)).not.toBeInTheDocument();
  });
});
