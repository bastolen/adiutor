/**
 * @file Tests for the controls of a task's subtasks: the form that creates
 * one by its title (emptied once it's created, kept when it's refused, focus
 * on the heading once the task is full, no Cancel outside a section), the
 * dialog its caller opens to put an existing task under the task by its
 * number (focus back on the caller's button), and a subtask's "⋯" menu,
 * which takes it off.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import Card from '@/components/ui/card';
import { useTransientState } from '@/components/ui/use-transient-state';
import { defined } from '@/lib/defined';
import { TASK_REFERENCE_MAX_LENGTH, TASK_TITLE_MAX_LENGTH } from '@/lib/input-rules';

import { AddExistingSubtask, QuickAddSubtask, SubtaskMenu } from './add-subtask';
import { addSubtaskAction, createSubtaskAction, removeSubtaskAction } from './subtask-actions';

vi.mock('./subtask-actions', () => ({
  addSubtaskAction: vi.fn(),
  createSubtaskAction: vi.fn(),
  removeSubtaskAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(addSubtaskAction).mockReset();
  vi.mocked(createSubtaskAction).mockReset();
  vi.mocked(removeSubtaskAction).mockReset();
});

/**
 * A button that opens the dialog, as the page's Add menu does.
 *
 * @returns The element.
 */
function OpensExisting() {
  const [open, setOpen] = useTransientState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={buttonRef} type="button" onClick={() => setOpen(true)}>
        Add
      </button>
      <AddExistingSubtask
        task="WR-12"
        example="WR-12"
        open={open}
        onOpenChange={setOpen}
        returnFocusTo={buttonRef}
      />
    </>
  );
}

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

  it('has no Cancel outside a section', () => {
    render(<QuickAddSubtask task="WR-12" detailsHref="/projects/WR/tasks/new?parent=WR-12" />);

    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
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
  it('sends the number typed, to put that task under this one, focus back on its opener', async () => {
    const user = userEvent.setup();
    vi.mocked(addSubtaskAction).mockResolvedValue({ ok: true, message: 'WR-5 added.' });
    render(<OpensExisting />);

    const opener = screen.getByRole('button', { name: 'Add' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Add an existing task' });
    expect(dialog).toHaveTextContent('It becomes a subtask of this task.');
    const field = screen.getByRole('textbox', { name: 'Task number' });
    expect(field).toHaveAccessibleDescription('For example WR-12.');
    expect(field).toHaveAttribute('maxlength', String(TASK_REFERENCE_MAX_LENGTH));
    await user.type(field, 'WR-5');
    await user.click(screen.getByRole('button', { name: 'Add as subtask' }));

    await waitFor(() => expect(addSubtaskAction).toHaveBeenCalledOnce());
    expect(sent(addSubtaskAction)).toEqual({ task: 'WR-12', subtask: 'WR-5' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe('SubtaskMenu', () => {
  it('takes the subtask off the task', async () => {
    const user = userEvent.setup();
    vi.mocked(removeSubtaskAction).mockResolvedValue({ ok: true, message: 'WR-13 removed.' });
    render(<SubtaskMenu task="WR-12" subtask="WR-13" />);

    await user.click(screen.getByRole('button', { name: 'Actions for WR-13' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove from this task' }));

    await waitFor(() => expect(removeSubtaskAction).toHaveBeenCalledOnce());
    expect(sent(removeSubtaskAction)).toEqual({ task: 'WR-12', subtask: 'WR-13' });
  });
});
