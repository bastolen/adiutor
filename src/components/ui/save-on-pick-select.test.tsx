/**
 * @file Tests for the select that saves as soon as a value is picked: what
 * it sends, how it reads while saving, and a refusal.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { ActionResult } from '@/lib/action-result';
import { defined } from '@/lib/defined';

import SaveOnPickSelect from './save-on-pick-select';

/** The action the select saves with. */
type SaveAction = (previous: ActionResult | null, formData: FormData) => Promise<ActionResult>;

/** The values to choose from. */
const OPTIONS = [
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

/**
 * Renders the select with an action.
 *
 * @param action - The action that saves a picked value.
 */
function renderSelect(action: SaveAction) {
  render(
    <SaveOnPickSelect
      action={action}
      fields={{ task: 'WR-12', from: 'todo' }}
      name="status"
      saved="todo"
      options={OPTIONS}
      label="Status"
      savingLabel="Saving…"
    />,
  );
}

describe('SaveOnPickSelect', () => {
  it('sends its fields with the value picked, and keeps focus', async () => {
    const action = vi.fn<SaveAction>().mockResolvedValue({ ok: true, message: 'Status saved.' });
    const user = userEvent.setup();
    renderSelect(action);

    const select = screen.getByRole('combobox', { name: 'Status' });
    expect(select).toHaveTextContent('To do');
    await user.click(select);
    await user.click(screen.getByRole('option', { name: 'In progress' }));

    await waitFor(() => expect(action).toHaveBeenCalledOnce());
    expect(Object.fromEntries(defined(action.mock.calls[0], 'the call')[1])).toEqual({
      task: 'WR-12',
      from: 'todo',
      status: 'in_progress',
    });
    expect(select).toHaveFocus();
  });

  it('says it is saving while it is, and stays focusable', async () => {
    /** Settles the save, which the test holds back until it has checked the busy state. */
    let finish: (result: ActionResult) => void = () => {};
    const action = vi.fn<SaveAction>(
      () =>
        new Promise<ActionResult>((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    renderSelect(action);

    const select = screen.getByRole('combobox', { name: 'Status' });
    await user.click(select);
    await user.click(screen.getByRole('option', { name: 'Done' }));

    await waitFor(() => expect(select).toHaveAttribute('aria-busy', 'true'));
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    expect(select).toHaveFocus();
    finish({ ok: true, message: 'Status saved.' });
    await waitFor(() => expect(select).not.toHaveAttribute('aria-busy'));
  });

  it('shows a refusal under it and goes back to the saved value', async () => {
    const action = vi.fn<SaveAction>().mockResolvedValue({
      ok: false,
      message: 'This task changed in the meantime. Check it and try again.',
    });
    const user = userEvent.setup();
    renderSelect(action);

    const select = screen.getByRole('combobox', { name: 'Status' });
    await user.click(select);
    await user.click(screen.getByRole('option', { name: 'Done' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('changed in the meantime');
    expect(select).toHaveTextContent('To do');
  });

  it('saves nothing when the saved value is picked again', async () => {
    const action = vi.fn<SaveAction>();
    const user = userEvent.setup();
    renderSelect(action);

    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(screen.getByRole('option', { name: 'To do' }));

    expect(action).not.toHaveBeenCalled();
  });
});
