/**
 * @file Tests for the "Edit details" dialog on a task's page: what it starts
 * with, what it sends with what it started from, and a refusal.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';

import renderInLocale from '../../../../../tests/i18n/render';
import { updateTaskDetailsAction } from './actions';
import EditTaskDetails, { type TaskDetailsValues } from './edit-task-details';

vi.mock('./actions', () => ({ updateTaskDetailsAction: vi.fn() }));

afterEach(() => {
  vi.mocked(updateTaskDetailsAction).mockReset();
});

/** A task's details as they are. */
const DETAILS: TaskDetailsValues = {
  title: 'Draw the banner',
  priority: 'normal',
  due: '2026-12-18',
  estimate: 90,
};

/**
 * What the action was sent last.
 *
 * @returns The form's fields.
 */
const sent = () =>
  Object.fromEntries(
    defined(vi.mocked(updateTaskDetailsAction).mock.calls.at(-1), 'the last call')[1],
  );

/**
 * Opens the dialog.
 *
 * @param user - The user who clicks.
 * @returns The dialog.
 */
async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Edit details' }));
  return screen.getByRole('dialog', { name: 'Edit this task’s details' });
}

describe('EditTaskDetails', () => {
  it('starts with the task’s details', async () => {
    const user = userEvent.setup();
    render(<EditTaskDetails task="WR-12" details={DETAILS} />);

    const dialog = await openDialog(user);

    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue('Draw the banner');
    expect(within(dialog).getByRole('combobox', { name: 'Priority' })).toHaveTextContent('Normal');
    expect(within(dialog).getByLabelText('Due date (optional)')).toHaveValue('2026-12-18');
    const estimate = within(dialog).getByRole('group', { name: 'Estimate (optional)' });
    expect(within(estimate).getByRole('spinbutton', { name: 'Hours' })).toHaveValue(1);
    expect(within(estimate).getByRole('spinbutton', { name: 'Minutes' })).toHaveValue(30);
    expect(dialog).toHaveTextContent('Each change shows in the task’s activity.');
  });

  it('saves the title, priority and due date with what it started from', async () => {
    vi.mocked(updateTaskDetailsAction).mockResolvedValue({ ok: true, message: 'Details saved.' });
    const user = userEvent.setup();
    render(<EditTaskDetails task="WR-12" details={DETAILS} />);

    const dialog = await openDialog(user);
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    await user.clear(title);
    await user.type(title, 'Draw the new banner');
    await user.click(within(dialog).getByRole('combobox', { name: 'Priority' }));
    await user.click(screen.getByRole('option', { name: 'High' }));
    // Emptied: no due date.
    fireEvent.change(within(dialog).getByLabelText('Due date (optional)'), {
      target: { value: '' },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Save details' }));

    await waitFor(() => expect(updateTaskDetailsAction).toHaveBeenCalledOnce());
    expect(sent()).toEqual({
      task: 'WR-12',
      title: 'Draw the new banner',
      priority: 'high',
      due: '',
      was_title: 'Draw the banner',
      was_priority: 'normal',
      was_due: '2026-12-18',
      estimate_hours: '1',
      estimate_minutes: '30',
      was_estimate: '90',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('sends an empty due date for a task without one', async () => {
    vi.mocked(updateTaskDetailsAction).mockResolvedValue({ ok: true, message: 'Nothing changed.' });
    const user = userEvent.setup();
    render(<EditTaskDetails task="WR-12" details={{ ...DETAILS, due: null }} />);

    const dialog = await openDialog(user);
    expect(within(dialog).getByLabelText('Due date (optional)')).toHaveValue('');
    await user.click(within(dialog).getByRole('button', { name: 'Save details' }));

    await waitFor(() => expect(updateTaskDetailsAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ due: '', was_due: '' });
  });

  it('sends an empty estimate for a task without one, and one that was typed', async () => {
    vi.mocked(updateTaskDetailsAction).mockResolvedValue({ ok: true, message: 'Details saved.' });
    const user = userEvent.setup();
    render(<EditTaskDetails task="WR-12" details={{ ...DETAILS, estimate: null }} />);

    const dialog = await openDialog(user);
    const estimate = within(dialog).getByRole('group', { name: 'Estimate (optional)' });
    expect(within(estimate).getByRole('spinbutton', { name: 'Hours' })).toHaveValue(null);
    await user.click(within(dialog).getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(updateTaskDetailsAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ estimate_hours: '', estimate_minutes: '', was_estimate: '' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const again = await openDialog(user);
    await user.type(
      within(within(again).getByRole('group', { name: 'Estimate (optional)' })).getByRole(
        'spinbutton',
        { name: 'Hours' },
      ),
      '5',
    );
    await user.click(within(again).getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(updateTaskDetailsAction).toHaveBeenCalledTimes(2));
    expect(sent()).toMatchObject({ estimate_hours: '5', estimate_minutes: '', was_estimate: '' });
  });

  it('keeps saying what it started from when the page behind it is refreshed', async () => {
    vi.mocked(updateTaskDetailsAction).mockResolvedValue({ ok: true, message: 'Details saved.' });
    const user = userEvent.setup();
    const { rerender } = render(<EditTaskDetails task="WR-12" details={DETAILS} />);

    const dialog = await openDialog(user);
    // Someone raised the priority, and the page behind the dialog shows it.
    rerender(<EditTaskDetails task="WR-12" details={{ ...DETAILS, priority: 'high' }} />);

    expect(within(dialog).getByRole('combobox', { name: 'Priority' })).toHaveTextContent('Normal');
    await user.click(within(dialog).getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(updateTaskDetailsAction).toHaveBeenCalledOnce());
    expect(sent()).toMatchObject({ priority: 'normal', was_priority: 'normal' });
  });

  it('shows a refusal in the dialog, which stays open with what was typed', async () => {
    vi.mocked(updateTaskDetailsAction).mockResolvedValue({
      ok: false,
      message: 'This task changed in the meantime. Check it and try again.',
    });
    const user = userEvent.setup();
    render(<EditTaskDetails task="WR-12" details={DETAILS} />);

    const dialog = await openDialog(user);
    await user.type(within(dialog).getByRole('textbox', { name: 'Title' }), ' today');
    await user.click(within(dialog).getByRole('button', { name: 'Save details' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('changed in the meantime');
    expect(within(dialog).getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Draw the banner today',
    );
  });

  it.each([
    ['nl-NL', 'Gegevens bewerken', 'Titel', 'Prioriteit', 'Gegevens opslaan'],
    ['es-ES', 'Editar datos', 'Título', 'Prioridad', 'Guardar datos'],
  ] as const)('speaks the reader’s language: %s', async (locale, button, title, priority, save) => {
    const user = userEvent.setup();
    renderInLocale(locale, <EditTaskDetails task="WR-12" details={DETAILS} />);

    await user.click(screen.getByRole('button', { name: button }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: title })).toBeInTheDocument();
    expect(within(dialog).getByRole('combobox', { name: priority })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: save })).toBeInTheDocument();
  });
});
