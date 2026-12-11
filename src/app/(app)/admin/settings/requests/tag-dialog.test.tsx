/**
 * @file Tests for the dialog that adds or edits a tag.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { TAG_NAME_MAX_LENGTH } from '@/lib/input-rules';

import { addTagAction, updateTagAction } from './actions';
import TagDialog from './tag-dialog';

vi.mock('./actions', () => ({ addTagAction: vi.fn(), updateTagAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addTagAction).mockReset();
  vi.mocked(updateTagAction).mockReset();
});

/**
 * The fields the last call of an action was sent.
 *
 * @param action - The mocked action.
 * @returns The form's fields.
 */
const sent = (action: typeof addTagAction) =>
  Object.fromEntries(defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1]);

describe('TagDialog', () => {
  it('adds a tag with its name and a tone, grey to begin with', async () => {
    vi.mocked(addTagAction).mockResolvedValue({ ok: true, message: 'Tag added.' });
    const user = userEvent.setup();
    render(<TagDialog />);

    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a tag' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveAttribute('maxlength', String(TAG_NAME_MAX_LENGTH));
    const tones = within(dialog).getByRole('group', { name: 'Colour' });
    expect(
      within(tones)
        .getAllByRole('radio')
        .map((radio) => radio.getAttribute('value')),
    ).toEqual(['grey', 'blue', 'green', 'yellow', 'red', 'purple']);
    expect(within(tones).getByRole('radio', { name: 'Grey' })).toBeChecked();
    await user.type(name, 'Billing');
    await user.click(within(tones).getByRole('radio', { name: 'Blue' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add tag' }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(sent(addTagAction)).toEqual({ name: 'Billing', tone: 'blue' });
  });

  it('edits a tag, starting from what it is, with a button named for it', async () => {
    vi.mocked(updateTagAction).mockResolvedValue({ ok: true, message: 'Tag saved.' });
    const user = userEvent.setup();
    render(<TagDialog tag={{ key: 'billing', name: 'Billing', tone: 'red' }} />);

    const button = screen.getByRole('button', { name: 'Edit Billing' });
    expect(button).toHaveTextContent('Edit');
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Edit Billing' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Billing');
    expect(within(dialog).getByRole('radio', { name: 'Red' })).toBeChecked();
    await user.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Invoices');
    await user.click(within(dialog).getByRole('button', { name: 'Save tag' }));

    await waitFor(() => expect(updateTagAction).toHaveBeenCalledOnce());
    expect(sent(updateTagAction)).toEqual({ tag: 'billing', name: 'Invoices', tone: 'red' });
  });

  it('keeps the dialog open, with what was typed, when the name is taken', async () => {
    vi.mocked(addTagAction).mockResolvedValue({
      ok: false,
      message: 'Another tag already has that name. Choose another one.',
    });
    const user = userEvent.setup();
    render(<TagDialog />);

    await user.click(screen.getByRole('button', { name: 'Add tag' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a tag' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Billing');
    await user.click(within(dialog).getByRole('radio', { name: 'Purple' }));
    await user.click(within(dialog).getByRole('button', { name: 'Add tag' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Another tag already has that name. Choose another one.',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Billing');
    expect(within(dialog).getByRole('radio', { name: 'Purple' })).toBeChecked();
  });
});
