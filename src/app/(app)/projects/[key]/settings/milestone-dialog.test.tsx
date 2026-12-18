/**
 * @file Tests for the dialog that adds or edits a milestone.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import { MILESTONE_DESCRIPTION_MAX_LENGTH, MILESTONE_NAME_MAX_LENGTH } from '@/lib/input-rules';

import { addMilestoneAction, changeMilestoneAction } from './milestone-actions';
import MilestoneDialog from './milestone-dialog';

vi.mock('./milestone-actions', () => ({
  addMilestoneAction: vi.fn(),
  changeMilestoneAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(addMilestoneAction).mockReset();
  vi.mocked(changeMilestoneAction).mockReset();
});

/** The project the dialog is about. */
const PROJECT = { key: 'WR', name: 'Website relaunch' };

/**
 * The fields the last call of an action was sent.
 *
 * @param action - The mocked action.
 * @returns The form's fields.
 */
const sent = (action: typeof addMilestoneAction) =>
  Object.fromEntries(defined(vi.mocked(action).mock.calls.at(-1), 'the last call')[1]);

describe('MilestoneDialog', () => {
  it('adds a milestone with a name, a description and a due date', async () => {
    vi.mocked(addMilestoneAction).mockResolvedValue({ ok: true, message: 'Milestone added.' });
    const user = userEvent.setup();
    render(<MilestoneDialog project={PROJECT} />);

    await user.click(screen.getByRole('button', { name: 'Add milestone' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a milestone to Website relaunch' });
    const name = within(dialog).getByRole('textbox', { name: 'Name' });
    expect(name).toHaveAttribute('maxlength', String(MILESTONE_NAME_MAX_LENGTH));
    // One line, as the service takes it: a field, not a box that takes line breaks.
    const description = within(dialog).getByRole('textbox', { name: 'Description' });
    expect(description).toBeInstanceOf(HTMLInputElement);
    expect(description).toHaveAttribute('autocomplete', 'off');
    expect(description).toHaveAttribute('maxlength', String(MILESTONE_DESCRIPTION_MAX_LENGTH));
    expect(within(dialog).getByLabelText('Due date')).toHaveAttribute('type', 'date');
    await user.type(name, 'Beta');
    await user.type(description, 'First users');
    await user.type(within(dialog).getByLabelText('Due date'), '2026-03-15');
    await user.click(within(dialog).getByRole('button', { name: 'Add milestone' }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(sent(addMilestoneAction)).toEqual({
      project: 'WR',
      name: 'Beta',
      description: 'First users',
      due: '2026-03-15',
    });
  });

  it('edits a milestone, starting from what it is, with a button named for it', async () => {
    vi.mocked(changeMilestoneAction).mockResolvedValue({ ok: true, message: 'Milestone saved.' });
    const user = userEvent.setup();
    render(
      <MilestoneDialog
        project={PROJECT}
        milestone={{ id: 'milestone-1', name: 'Beta', description: 'Users', dueOn: '2026-03-15' }}
      />,
    );

    const button = screen.getByRole('button', { name: 'Edit Beta' });
    expect(button).toHaveTextContent('Edit');
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Edit Beta' });
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Beta');
    expect(within(dialog).getByRole('textbox', { name: 'Description' })).toHaveValue('Users');
    expect(within(dialog).getByLabelText('Due date')).toHaveValue('2026-03-15');
    await user.clear(within(dialog).getByRole('textbox', { name: 'Name' }));
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Public beta');
    await user.click(within(dialog).getByRole('button', { name: 'Save milestone' }));

    await waitFor(() => expect(changeMilestoneAction).toHaveBeenCalledOnce());
    expect(sent(changeMilestoneAction)).toEqual({
      project: 'WR',
      milestone: 'milestone-1',
      name: 'Public beta',
      description: 'Users',
      due: '2026-03-15',
    });
  });

  it('keeps the dialog open, with what was typed, when it is refused', async () => {
    vi.mocked(addMilestoneAction).mockResolvedValue({
      ok: false,
      message: 'A project has at most 50 open milestones. Close one first.',
    });
    const user = userEvent.setup();
    render(<MilestoneDialog project={PROJECT} />);

    await user.click(screen.getByRole('button', { name: 'Add milestone' }));
    const dialog = screen.getByRole('dialog', { name: 'Add a milestone to Website relaunch' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Beta');
    await user.click(within(dialog).getByRole('button', { name: 'Add milestone' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('at most 50');
    expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Beta');
  });
});
