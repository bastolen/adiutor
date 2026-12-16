/**
 * @file Tests for the Companies card of a project's Settings: with no company
 * left, "Give access" stays reachable and points to the note that says why.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import CompaniesCard from './companies-card';

vi.mock('./actions', () => ({
  changeLevelAction: vi.fn(),
  giveAccessAction: vi.fn(),
  removeAccessAction: vi.fn(),
}));

/** The project the card is about. */
const PROJECT = { key: 'WR', name: 'Website relaunch', archived: false };

describe('CompaniesCard', () => {
  it('keeps "Give access" reachable and says why it is off when every company has access', () => {
    render(<CompaniesCard project={PROJECT} companies={[]} choices={[]} />);
    const give = screen.getByRole('button', { name: 'Give access' });
    expect(give).toHaveAttribute('aria-disabled', 'true');
    expect(give).toHaveAccessibleDescription('Every active company has access already.');
  });

  it('shows no note while a company can still be given access', () => {
    render(
      <CompaniesCard
        project={PROJECT}
        companies={[]}
        choices={[{ id: 'company-1', name: 'Adiutor Tests Alpha' }]}
      />,
    );
    expect(screen.queryByText(/already/)).not.toBeInTheDocument();
  });
});
