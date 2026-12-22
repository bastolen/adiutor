/**
 * @file Tests for the "Make a copy" dialog of a company's Data tab: the choice
 * between the company's copy and the staff's, a kind being made that can't be
 * chosen, and the button that's off only when both are being made.
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import MakeCopyDialog from './make-copy-dialog';

vi.mock('./actions', () => ({ default: vi.fn() }));

/** The company the copy is of. */
const COMPANY = { slug: 'adiutor-tests', name: 'Adiutor Tests' };

/** Opens the dialog and returns its two radio buttons. */
async function open() {
  await userEvent.setup().click(screen.getByRole('button', { name: 'Make a copy' }));
  return {
    company: screen.getByRole('radio', { name: 'For the company' }),
    staff: screen.getByRole('radio', { name: 'For the staff' }),
  };
}

describe('MakeCopyDialog', () => {
  it('offers both kinds, the company’s chosen', async () => {
    render(<MakeCopyDialog company={COMPANY} making={[]} />);
    const { company, staff } = await open();
    expect(company).toBeChecked();
    expect(staff).toBeEnabled();
    expect(staff).toHaveAccessibleDescription(/internal notes/);
  });

  it('turns off the kind being made, says why and chooses the other', async () => {
    render(<MakeCopyDialog company={COMPANY} making={['company']} />);
    const { company, staff } = await open();
    expect(company).toBeDisabled();
    expect(company).toHaveAccessibleDescription(/being made/);
    expect(staff).toBeChecked();
  });

  it('keeps its button focusable but off while both are being made', () => {
    render(<MakeCopyDialog company={COMPANY} making={['company', 'staff']} />);
    expect(screen.getByRole('button', { name: 'Make a copy' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
