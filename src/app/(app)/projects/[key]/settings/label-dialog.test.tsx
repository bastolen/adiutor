/**
 * @file Tests for the dialog that adds or edits a label.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { LABEL_NAME_MAX_LENGTH } from '@/lib/input-rules';

import { addLabelAction, changeLabelAction } from './label-actions';
import LabelDialog from './label-dialog';

vi.mock('./label-actions', () => ({ addLabelAction: vi.fn(), changeLabelAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addLabelAction).mockReset();
  vi.mocked(changeLabelAction).mockReset();
});

/** The project the dialog is about. */
const PROJECT = { key: 'WR', name: 'Website relaunch' };

/**
 * The fields the last call of an action was sent.
 *
 * @param action - The mocked action.
 * @returns The form's fields.
 */
const sent = (action: typeof addLabelAction) =>
  Object.fromEntries(defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1]);

describe('LabelDialog', () => {
  it('adds a label with a name and a colour, grey to begin with', async () => {
    vi.mocked(addLabelAction).mockResolvedValue({ ok: true, message: 'Label added.' });
    const user = userEvent.setup();
    render(<LabelDialog project={PROJECT} />);

    await user.click(screen.getByRole('button', { name: 'Add label' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a label to Website relaunch' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveAttribute('maxlength', String(LABEL_NAME_MAX_LENGTH));
    expect(within(dialog).getByRole('combobox', { name: 'Colour' })).toHaveTextContent('Grey');
    await user.type(name, 'Bug');
    await user.click(within(dialog).getByRole('button', { name: 'Add label' }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(sent(addLabelAction)).toEqual({ project: 'WR', name: 'Bug', tone: 'grey' });
  });

  it('edits a label, starting from what it is, with a button named for it', async () => {
    vi.mocked(changeLabelAction).mockResolvedValue({ ok: true, message: 'Label saved.' });
    const user = userEvent.setup();
    render(<LabelDialog project={PROJECT} label={{ key: 'bug', name: 'Bug', tone: 'red' }} />);

    const button = screen.getByRole('button', { name: 'Edit Bug' });
    expect(button).toHaveTextContent('Edit');
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Edit Bug' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Bug');
    expect(within(dialog).getByRole('combobox', { name: 'Colour' })).toHaveTextContent('Red');
    await user.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Defect');
    await user.click(within(dialog).getByRole('button', { name: 'Save label' }));

    await waitFor(() => expect(changeLabelAction).toHaveBeenCalledOnce());
    expect(sent(changeLabelAction)).toEqual({
      project: 'WR',
      label: 'bug',
      name: 'Defect',
      tone: 'red',
    });
  });

  it('keeps the dialog open, with what was typed, when the name is taken', async () => {
    vi.mocked(addLabelAction).mockResolvedValue({
      ok: false,
      message: 'Another label already has that name. Choose another one.',
    });
    const user = userEvent.setup();
    render(<LabelDialog project={PROJECT} />);

    await user.click(screen.getByRole('button', { name: 'Add label' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a label to Website relaunch' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Bug');
    await user.click(within(dialog).getByRole('button', { name: 'Add label' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Another label');
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Bug');
  });
});
