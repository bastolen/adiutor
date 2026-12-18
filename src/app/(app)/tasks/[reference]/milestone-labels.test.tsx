/**
 * @file Tests for the controls of a task's page that change its milestone
 * and labels: the milestone's "⋯" menu (change it in a dialog, or remove the
 * task from it from the milestone the page showed), the milestone dialog's
 * choices, the labels dialog (the labels offered, an archived one only while
 * the task has it, what it sends, and that it keeps what it opened with) and
 * the languages.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defined } from '@/lib/defined';
import type { TaskLabelView, TaskMilestoneView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import { changeTaskLabelsAction, setTaskMilestoneAction } from './actions';
import { LabelsMenu, MilestoneMenu } from './milestone-labels';

vi.mock('./actions', () => ({
  changeTaskLabelsAction: vi.fn(),
  setTaskMilestoneAction: vi.fn(),
}));

afterEach(() => {
  vi.mocked(changeTaskLabelsAction).mockReset();
  vi.mocked(setTaskMilestoneAction).mockReset();
});

/** An open milestone. */
const ALPHA: TaskMilestoneView = { id: 'm-1', name: 'Alpha', dueOn: null, closed: false };

/** An open milestone with a due date. */
const BETA: TaskMilestoneView = { id: 'm-2', name: 'Beta', dueOn: '2027-03-15', closed: false };

/** A closed milestone. */
const GAMMA: TaskMilestoneView = { id: 'm-3', name: 'Gamma', dueOn: null, closed: true };

/** The project's milestones as a task may choose them: open ones, and the closed one it's in. */
const MILESTONES: TaskMilestoneView[] = [ALPHA, BETA, GAMMA];

/** A label in use. */
const DESIGN: TaskLabelView = { key: 'design', name: 'Design', tone: 'blue', archived: false };

/** Another label in use. */
const URGENT: TaskLabelView = { key: 'urgent', name: 'Urgent', tone: 'red', archived: false };

/** An archived label. */
const OLD: TaskLabelView = { key: 'old', name: 'Old', tone: 'grey', archived: true };

/** The project's labels a task may choose: those in use, and the archived one it has. */
const LABELS: TaskLabelView[] = [DESIGN, URGENT, OLD];

/**
 * What an action was sent last: each field with its values.
 *
 * @param action - The mocked action.
 * @returns The form's fields.
 */
function sent(
  action: typeof setTaskMilestoneAction | typeof changeTaskLabelsAction,
): Record<string, string[]> {
  const [, data] = defined(vi.mocked(action).mock.calls.at(-1), 'the last call');
  return Object.fromEntries(
    [...new Set(data.keys())].map((name) => [name, data.getAll(name).map(String)]),
  );
}

/**
 * Opens a row's menu and picks an entry.
 *
 * @param user - The user who clicks.
 * @param menu - The menu button's name.
 * @param entry - The entry's name.
 */
async function pick(user: ReturnType<typeof userEvent.setup>, menu: string, entry: string) {
  await user.click(screen.getByRole('button', { name: menu }));
  await user.click(screen.getByRole('menuitem', { name: entry }));
}

describe('MilestoneMenu', () => {
  it('offers to change the milestone and to take the task out of it', async () => {
    const user = userEvent.setup();
    render(<MilestoneMenu task="WR-12" milestone={BETA} milestones={MILESTONES} />);

    await user.click(screen.getByRole('button', { name: 'Actions for the milestone' }));

    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Change milestone…',
      'Remove from milestone',
    ]);
  });

  it('opens the dialog with the milestone the task is in chosen, closed ones marked, and gives focus back', async () => {
    const user = userEvent.setup();
    render(<MilestoneMenu task="WR-12" milestone={BETA} milestones={MILESTONES} />);
    const button = screen.getByRole('button', { name: 'Actions for the milestone' });

    await pick(user, 'Actions for the milestone', 'Change milestone…');
    const dialog = await screen.findByRole('dialog', { name: 'Milestone' });
    const select = within(dialog).getByRole('combobox', { name: 'Milestone' });
    expect(select).toHaveTextContent('Beta');
    await user.click(select);
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Alpha',
      'Beta',
      'Gamma (closed)',
    ]);
    await user.keyboard('{Escape}{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(button).toHaveFocus());
  });

  it('sends the milestone chosen with the one the page showed', async () => {
    vi.mocked(setTaskMilestoneAction).mockResolvedValue({ ok: true, message: 'Milestone saved.' });
    const user = userEvent.setup();
    render(<MilestoneMenu task="WR-12" milestone={BETA} milestones={MILESTONES} />);

    await pick(user, 'Actions for the milestone', 'Change milestone…');
    const dialog = await screen.findByRole('dialog', { name: 'Milestone' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Milestone' }));
    await user.click(screen.getByRole('option', { name: 'Alpha' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save milestone' }));

    await waitFor(() => expect(setTaskMilestoneAction).toHaveBeenCalledTimes(1));
    expect(sent(setTaskMilestoneAction)).toEqual({
      task: ['WR-12'],
      from: ['m-2'],
      milestone: ['m-1'],
    });
  });

  it('takes the task out of its milestone from the one the page showed', async () => {
    vi.mocked(setTaskMilestoneAction).mockResolvedValue({
      ok: true,
      message: 'Removed from the milestone.',
    });
    const user = userEvent.setup();
    render(<MilestoneMenu task="WR-12" milestone={BETA} milestones={MILESTONES} />);

    await pick(user, 'Actions for the milestone', 'Remove from milestone');

    await waitFor(() => expect(setTaskMilestoneAction).toHaveBeenCalledTimes(1));
    expect(sent(setTaskMilestoneAction)).toEqual({
      task: ['WR-12'],
      milestone: [''],
      from: ['m-2'],
    });
  });

  it('can’t change the milestone when it’s the only one to choose', async () => {
    const user = userEvent.setup();
    render(<MilestoneMenu task="WR-12" milestone={GAMMA} milestones={[GAMMA]} />);

    await user.click(screen.getByRole('button', { name: 'Actions for the milestone' }));

    expect(screen.getByRole('menuitem', { name: 'Change milestone…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Remove from milestone' })).toBeEnabled();
  });
});

describe('LabelsMenu', () => {
  it('opens the dialog with the task’s labels as chips, and offers the labels it may have', async () => {
    const user = userEvent.setup();
    render(<LabelsMenu task="WR-12" labels={[DESIGN, OLD]} choices={LABELS} />);

    await pick(user, 'Actions for the labels', 'Change labels…');
    const dialog = await screen.findByRole('dialog', { name: 'Labels' });
    expect(
      within(within(dialog).getByRole('list', { name: 'Labels' }))
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Design', 'Old']);

    await user.click(within(dialog).getByRole('combobox', { name: 'Labels' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Design',
      'Urgent',
      'Old',
    ]);
    // The archived label it has can be taken off, not added again.
    expect(screen.getByRole('option', { name: 'Old' })).toHaveAttribute('aria-selected', 'true');
  });

  it('sends the labels chosen with those the task had when it opened', async () => {
    vi.mocked(changeTaskLabelsAction).mockResolvedValue({ ok: true, message: 'Labels saved.' });
    const user = userEvent.setup();
    render(<LabelsMenu task="WR-12" labels={[DESIGN, OLD]} choices={LABELS} />);

    await pick(user, 'Actions for the labels', 'Change labels…');
    const dialog = await screen.findByRole('dialog', { name: 'Labels' });
    await user.click(within(dialog).getByRole('button', { name: 'Remove Old' }));
    await user.click(within(dialog).getByRole('combobox', { name: 'Labels' }));
    await user.keyboard('urg{Enter}{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Save labels' }));

    await waitFor(() => expect(changeTaskLabelsAction).toHaveBeenCalledTimes(1));
    expect(sent(changeTaskLabelsAction)).toMatchObject({
      task: ['WR-12'],
      label: ['design', 'urgent'],
      was_label: ['design', 'old'],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('keeps what it opened with when the page behind it is refreshed', async () => {
    vi.mocked(changeTaskLabelsAction).mockResolvedValue({ ok: true, message: 'Labels saved.' });
    const user = userEvent.setup();
    const { rerender } = render(<LabelsMenu task="WR-12" labels={[DESIGN]} choices={LABELS} />);

    await pick(user, 'Actions for the labels', 'Change labels…');
    const dialog = await screen.findByRole('dialog', { name: 'Labels' });
    // A colleague added Urgent meanwhile, and the page behind the dialog shows it.
    rerender(<LabelsMenu task="WR-12" labels={[DESIGN, URGENT]} choices={LABELS} />);

    await user.click(within(dialog).getByRole('button', { name: 'Save labels' }));
    await waitFor(() => expect(changeTaskLabelsAction).toHaveBeenCalledTimes(1));
    expect(sent(changeTaskLabelsAction)).toMatchObject({
      label: ['design'],
      was_label: ['design'],
    });
  });

  it.each([
    ['nl-NL', 'Acties voor de labels', 'Labels wijzigen…', 'Labels opslaan'],
    ['es-ES', 'Acciones de las etiquetas', 'Cambiar etiquetas…', 'Guardar etiquetas'],
  ] as const)('speaks %s', async (locale, menu, entry, save) => {
    const user = userEvent.setup();
    renderInLocale(locale, <LabelsMenu task="WR-12" labels={[]} choices={LABELS} />);

    await pick(user, menu, entry);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: save })).toBeInTheDocument();
  });
});
