/**
 * @file Tests for the dialog that adds or edits a custom field.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { FIELD_NAME_MAX_LENGTH } from '@/lib/input-rules';

import { addFieldAction, updateFieldAction } from './actions';
import FieldDialog, { type EditedField } from './field-dialog';

vi.mock('./actions', () => ({ addFieldAction: vi.fn(), updateFieldAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addFieldAction).mockReset();
  vi.mocked(updateFieldAction).mockReset();
});

/**
 * The form the last call of an action was sent.
 *
 * @param action - The mocked action.
 * @returns The form.
 */
const sent = (action: typeof addFieldAction) =>
  defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1];

/** A choice field with two options, the second archived. */
const ENVIRONMENT: EditedField = {
  key: 'environment',
  name: 'Environment',
  description: 'Where it happened.',
  kind: 'choice',
  filledBy: 'company',
  required: true,
  multiple: true,
  placement: 'card',
  options: [
    { key: 'production', name: 'Production', archived: false },
    { key: 'staging', name: 'Staging', archived: true },
  ],
};

describe('FieldDialog', () => {
  it('adds a short text the company fills in, shown in Details, to begin with', async () => {
    vi.mocked(addFieldAction).mockResolvedValue({ ok: true, message: 'Field added.' });
    const user = userEvent.setup();
    render(<FieldDialog />);

    await user.click(screen.getByRole('button', { name: 'Add field' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a field' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveAttribute('maxlength', String(FIELD_NAME_MAX_LENGTH));
    expect(within(dialog).getByRole('combobox', { name: 'Kind' })).toHaveTextContent('Short text');
    expect(within(dialog).getByRole('radio', { name: /^The company/ })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: /^In Details/ })).toBeChecked();
    expect(within(dialog).queryByRole('group', { name: 'Options' })).not.toBeInTheDocument();
    await user.type(name, 'Order number');
    await user.click(within(dialog).getByRole('checkbox', { name: /^Required when raising/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add field' }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    const form = sent(addFieldAction);
    expect(Object.fromEntries(form)).toEqual({
      name: 'Order number',
      description: '',
      kind: 'short_text',
      filledBy: 'company',
      required: 'yes',
      placement: 'details',
    });
  });

  it('asks Required only for the company, and Several choices and options only for a choice', async () => {
    vi.mocked(addFieldAction).mockResolvedValue({ ok: true, message: 'Field added.' });
    const user = userEvent.setup();
    render(<FieldDialog />);

    await user.click(screen.getByRole('button', { name: 'Add field' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a field' });
    await user.click(within(dialog).getByRole('radio', { name: /^The staff only/ }));
    expect(
      within(dialog).queryByRole('checkbox', { name: /^Required when raising/ }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: 'Kind' }));
    await user.click(screen.getByRole('option', { name: 'Choice' }));
    const options = within(dialog).getByRole('group', { name: 'Options' });
    await user.type(within(options).getByRole('textbox', { name: 'Option 1' }), 'Production');
    await user.click(within(options).getByRole('button', { name: 'Add option' }));
    await user.type(within(options).getByRole('textbox', { name: 'Option 2' }), 'Staging');
    await user.click(within(dialog).getByRole('checkbox', { name: /^Several choices/ }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Environment');
    await user.click(within(dialog).getByRole('button', { name: 'Add field' }));

    await waitFor(() => expect(addFieldAction).toHaveBeenCalledOnce());
    const form = sent(addFieldAction);
    expect(form.get('kind')).toBe('choice');
    expect(form.get('filledBy')).toBe('staff');
    expect(form.get('multiple')).toBe('yes');
    expect(form.has('required')).toBe(false);
    expect(form.getAll('optionName')).toEqual(['Production', 'Staging']);
    expect(form.getAll('optionKey')).toEqual(['', '']);
    expect(form.getAll('optionArchived')).toEqual(['no', 'no']);
  });

  it('edits a field, starting from what it is, with what’s fixed shown and not asked', async () => {
    vi.mocked(updateFieldAction).mockResolvedValue({ ok: true, message: 'Field saved.' });
    const user = userEvent.setup();
    render(<FieldDialog field={ENVIRONMENT} />);

    const button = screen.getByRole('button', { name: 'Edit Environment' });
    expect(button).toHaveTextContent('Edit');
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Edit Environment' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Environment');
    expect(within(dialog).getByRole('textbox', { name: /^Hint/ })).toHaveValue(
      'Where it happened.',
    );
    expect(within(dialog).queryByRole('combobox', { name: 'Kind' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio', { name: /^The company/ })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Choice')).toBeInTheDocument();
    expect(within(dialog).getByText('Several')).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: /^Required when raising/ })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: /^In the Fields card/ })).toBeChecked();
    const options = within(dialog).getByRole('group', { name: 'Options' });
    expect(within(options).getByRole('textbox', { name: /^Option 2/ })).toHaveAccessibleDescription(
      'Archived: it can’t be chosen any more.',
    );
    await user.click(within(options).getByRole('button', { name: 'Restore option 2' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save field' }));

    await waitFor(() => expect(updateFieldAction).toHaveBeenCalledOnce());
    const form = sent(updateFieldAction);
    expect(form.get('field')).toBe('environment');
    expect(form.has('kind')).toBe(false);
    expect(form.getAll('optionKey')).toEqual(['production', 'staging']);
    expect(form.getAll('optionArchived')).toEqual(['no', 'no']);
  });

  it('keeps the dialog open, with what was typed, when the name is taken', async () => {
    vi.mocked(addFieldAction).mockResolvedValue({
      ok: false,
      message: 'Another field already has that name. Choose another one.',
    });
    const user = userEvent.setup();
    render(<FieldDialog />);

    await user.click(screen.getByRole('button', { name: 'Add field' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a field' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Version');
    await user.click(within(dialog).getByRole('radio', { name: /^In the Fields card/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add field' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Another field already has that name. Choose another one.',
    );
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Version');
    expect(within(dialog).getByRole('radio', { name: /^In the Fields card/ })).toBeChecked();
  });
});
