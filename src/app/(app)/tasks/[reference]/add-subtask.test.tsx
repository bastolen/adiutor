/**
 * @file Tests for the controls that add a subtask: the field that creates
 * one by its title (emptied once it's created, kept when it's refused, focus
 * on the card's heading once the task is full) and
 * the dialog that puts an existing task under the task by its number.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import Card from '@/components/ui/card';
import { defined } from '@/lib/defined';
import { TASK_REFERENCE_MAX_LENGTH, TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { AddExistingSubtask, QuickAddSubtask } from './add-subtask';
import { addSubtaskAction, createSubtaskAction } from './subtask-actions';

vi.mock('./subtask-actions', () => ({ addSubtaskAction: vi.fn(), createSubtaskAction: vi.fn() }));

afterEach(() => {
  vi.mocked(addSubtaskAction).mockReset();
  vi.mocked(createSubtaskAction).mockReset();
});

/**
 * What the last call of an action sent.
 *
 * @param action - The action.
 * @returns The form's fields.
 */
function sent(action: typeof addSubtaskAction): Record<string, FormDataEntryValue> {
  const [, data] = defined(vi.mocked(action).mock.calls.at(-1), 'the last call');
  return Object.fromEntries(data);
}

describe('QuickAddSubtask', () => {
  it('creates a subtask from its title, and empties the field for the next one', async () => {
    const user = userEvent.setup();
    vi.mocked(createSubtaskAction).mockResolvedValue({
      ok: true,
      message: 'Subtask WR-13 created.',
    });
    render(<QuickAddSubtask task="WR-12" detailsHref="/projects/WR/tasks/new?parent=WR-12" />);

    const field = screen.getByRole('textbox', { name: 'New subtask' });
    expect(field).toHaveAttribute('maxlength', String(TASK_TITLE_MAX_LENGTH));
    expect(field).toHaveAccessibleDescription(/next number/);
    await user.type(field, 'Pick the photos{Enter}');

    await waitFor(() => expect(createSubtaskAction).toHaveBeenCalledOnce());
    expect(sent(createSubtaskAction)).toEqual({ task: 'WR-12', title: 'Pick the photos' });
    await waitFor(() => expect(field).toHaveValue(''));
    expect(field).toHaveFocus();
  });

  it('moves focus to the card’s heading once the subtask that fills the task takes it away', async () => {
    const user = userEvent.setup();
    vi.mocked(createSubtaskAction).mockResolvedValue({
      ok: true,
      message: 'Subtask WR-62 created.',
    });
    /**
     * The card with the field, or with the line that says the task is full.
     *
     * @param full - Whether the task has as many subtasks as it may.
     * @returns The element.
     */
    const card = (full: boolean) => (
      <Card title="Subtasks">
        {full ? (
          <p>Full.</p>
        ) : (
          <QuickAddSubtask task="WR-12" detailsHref="/projects/WR/tasks/new?parent=WR-12" />
        )}
      </Card>
    );
    const { rerender } = render(card(false));

    await user.type(screen.getByRole('textbox', { name: 'New subtask' }), 'The last one{Enter}');
    await waitFor(() => expect(createSubtaskAction).toHaveBeenCalledOnce());
    // The refresh brings the full list.
    rerender(card(true));

    await waitFor(() => expect(screen.getByRole('heading', { name: 'Subtasks' })).toHaveFocus());
  });

  it('keeps the title when the subtask is refused, and says why', async () => {
    const user = userEvent.setup();
    vi.mocked(createSubtaskAction).mockResolvedValue({ ok: false, message: 'Refused.' });
    render(<QuickAddSubtask task="WR-12" detailsHref="/projects/WR/tasks/new?parent=WR-12" />);

    await user.type(screen.getByRole('textbox', { name: 'New subtask' }), 'Pick the photos');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Refused.');
    expect(screen.getByRole('textbox', { name: 'New subtask' })).toHaveValue('Pick the photos');
  });
});

describe('AddExistingSubtask', () => {
  it('sends the number typed, to put that task under this one', async () => {
    const user = userEvent.setup();
    vi.mocked(addSubtaskAction).mockResolvedValue({ ok: true, message: 'WR-5 added.' });
    render(<AddExistingSubtask task="WR-12" example="WR-12" />);

    await user.click(screen.getByRole('button', { name: 'Add existing task' }));
    const dialog = screen.getByRole('dialog', { name: 'Add an existing task' });
    expect(dialog).toHaveTextContent('It becomes a subtask of this task.');
    const field = screen.getByRole('textbox', { name: 'Task number' });
    expect(field).toHaveAccessibleDescription('For example WR-12.');
    expect(field).toHaveAttribute('maxlength', String(TASK_REFERENCE_MAX_LENGTH));
    await user.type(field, 'WR-5');
    await user.click(screen.getByRole('button', { name: 'Add as subtask' }));

    await waitFor(() => expect(addSubtaskAction).toHaveBeenCalledOnce());
    expect(sent(addSubtaskAction)).toEqual({ task: 'WR-12', subtask: 'WR-5' });
  });
});
