/**
 * @file Tests for the "Delete company" card: what its dialog says and asks,
 * and the checkbox for the accounts of the people who are only there.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import DeleteCard from './delete-card';

vi.mock('./actions', () => ({ planDeletionAction: vi.fn() }));

/** The company. */
const COMPANY = {
  id: '01890a5d-ac96-774b-bcce-b302099a8057',
  slug: 'adiutor-tests',
  name: 'Adiutor Tests',
};

/** Opens the dialog and returns it. */
async function open() {
  await userEvent.setup().click(screen.getByRole('button', { name: 'Delete for good…' }));
  return screen.getByRole('dialog', { name: 'Delete Adiutor Tests for good?' });
}

describe('DeleteCard', () => {
  it('says what goes and stays, links to the Data tab and asks for the name', async () => {
    render(<DeleteCard company={COMPANY} onlyHere={2} />);
    const dialog = await open();
    expect(dialog).toHaveTextContent('In 14 days the company goes');
    expect(dialog).toHaveTextContent('under “Deleted companies”');
    expect(
      screen.getByRole('link', { name: 'make one on the company’s Data tab' }),
    ).toHaveAttribute('href', '/companies/adiutor-tests/data');
    expect(
      screen.getByRole('textbox', { name: "This company's name" }),
    ).toHaveAccessibleDescription('Type Adiutor Tests to confirm.');
    expect(
      screen.getByRole('checkbox', {
        name: 'Also delete the accounts of the 2 people who are only at this company',
      }),
    ).not.toBeChecked();
  });

  it('offers no accounts to delete when nobody is only there', async () => {
    render(<DeleteCard company={COMPANY} onlyHere={0} />);
    const dialog = await open();
    expect(dialog).toHaveTextContent('Nobody is only at this company');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
