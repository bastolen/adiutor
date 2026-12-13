/**
 * @file Tests for the dialog that changes the user's name: its button, what
 * it starts on, saving, a refusal, and starting fresh on reopening.
 */
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SignedInAsMarker } from '@/components/ui/signed-in-as';

import renderInLocale from '../../../../tests/i18n/render';
import { updateNameAction } from './actions';
import NameDialog from './name-dialog';

vi.mock('./actions', () => ({ updateNameAction: vi.fn() }));

afterEach(() => {
  vi.mocked(updateNameAction).mockReset();
});

describe('NameDialog', () => {
  it('opens a dialog on the saved name, and saves the new one', async () => {
    vi.mocked(updateNameAction).mockResolvedValue({ ok: true, message: 'Name saved.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <NameDialog name="Ada Tester" />);

    await user.click(screen.getByRole('button', { name: 'Edit Name' }));
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(field).toHaveValue('Ada Tester');
    await user.clear(field);
    await user.type(field, 'Ada Lovelace');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    await waitFor(() => expect(updateNameAction).toHaveBeenCalledOnce());
    expect(vi.mocked(updateNameAction).mock.calls[0]?.[1].get('name')).toBe('Ada Lovelace');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('offers to set one up while there is no name', () => {
    renderInLocale('en-US', <NameDialog name="" />);

    expect(screen.getByRole('button', { name: 'Set up Name' })).toHaveTextContent('Set up');
  });

  it('stays open with what was typed when the name is refused', async () => {
    vi.mocked(updateNameAction).mockResolvedValue({ ok: false, message: 'Enter a name.' });
    const user = userEvent.setup();
    renderInLocale('en-US', <NameDialog name="Ada Tester" />);

    await user.click(screen.getByRole('button', { name: 'Edit Name' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), ' Jr');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Ada Tester Jr');
  });

  it('starts on the saved name again after the dialog was cancelled', async () => {
    const user = userEvent.setup();
    renderInLocale('en-US', <NameDialog name="Ada Tester" />);

    await user.click(screen.getByRole('button', { name: 'Edit Name' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), ' Jr');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Edit Name' }));

    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Ada Tester');
    expect(updateNameAction).not.toHaveBeenCalled();
  });

  it('speaks Dutch', async () => {
    const user = userEvent.setup();
    renderInLocale('nl-NL', <NameDialog name="Ada Tester" />);

    await user.click(screen.getByRole('button', { name: 'Naam bewerken' }));

    expect(screen.getByRole('button', { name: 'Naam opslaan' })).toBeInTheDocument();
  });

  it('turns the button off while a staff member is signed in as the user', () => {
    renderInLocale(
      'en-US',
      <>
        <NameDialog name="Ada Tester" />
        <SignedInAsMarker />
      </>,
    );

    expect(screen.getByRole('button', { name: 'Edit Name' })).toHaveAttribute('disabled');
  });
});
