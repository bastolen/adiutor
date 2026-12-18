/**
 * @file Tests for the controls of a task's page that change its milestone
 * and labels: the milestone's "⋯" menu (change it in a dialog, or remove the
 * task from it from the milestone the page showed), the milestone dialog's
 * choices, that it keeps the milestone it opened with and stays open, with
 * its refusal, when the page behind it refreshes (also when that takes away
 * what opened it, whose card's heading then gets focus), the labels dialog
 * (the labels offered, an archived one only while the task has it, what it
 * sends, and that it keeps what it opened with) and the languages.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Card from '@/components/ui/card';
import { defined } from '@/lib/defined';
import type { TaskLabelView, TaskMilestoneView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import stubLayout from '../../../../../tests/ui/layout';
import {
  changeTaskLabelsAction,
  removeTaskMilestoneAction,
  setTaskMilestoneAction,
} from './actions';
import { LabelsMenu, MilestoneDialogHost, MilestoneMenu } from './milestone-labels';

vi.mock('./actions', () => ({
  changeTaskLabelsAction: vi.fn(),
  removeTaskMilestoneAction: vi.fn(),
  setTaskMilestoneAction: vi.fn(),
}));

// Elements have a box, so the focus fallback sees what's shown (jsdom draws nothing).
beforeEach(() => {
  stubLayout();
});

afterEach(() => {
  vi.mocked(changeTaskLabelsAction).mockReset();
  vi.mocked(removeTaskMilestoneAction).mockReset();
  vi.mocked(setTaskMilestoneAction).mockReset();
  vi.restoreAllMocks();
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
  action:
    | typeof setTaskMilestoneAction
    | typeof removeTaskMilestoneAction
    | typeof changeTaskLabelsAction,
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

/**
 * The Details card with the Milestone row's menu while the task is in a
 * milestone, inside the page's milestone dialog, as the page renders them.
 *
 * @param props - Component props.
 * @param props.milestone - The milestone the task is in, or `null` for none (no row then).
 * @param props.milestones - The milestones to choose from.
 * @returns The element.
 */
function Details({
  milestone,
  milestones = MILESTONES,
}: {
  milestone: TaskMilestoneView | null;
  milestones?: TaskMilestoneView[];
}): ReactElement {
  return (
    <MilestoneDialogHost task="WR-12" current={milestone} milestones={milestones}>
      <Card title="Details">
        {milestone && <MilestoneMenu task="WR-12" milestone={milestone} milestones={milestones} />}
      </Card>
    </MilestoneDialogHost>
  );
}

describe('MilestoneMenu', () => {
  it('offers to change the milestone and to take the task out of it', async () => {
    const user = userEvent.setup();
    render(<Details milestone={BETA} />);

    await user.click(screen.getByRole('button', { name: 'Actions for the milestone' }));

    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Change milestone…',
      'Remove from milestone',
    ]);
  });

  it('opens the dialog with the milestone the task is in chosen, closed ones marked, and gives focus back', async () => {
    const user = userEvent.setup();
    render(<Details milestone={BETA} />);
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
    render(<Details milestone={BETA} />);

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
    vi.mocked(removeTaskMilestoneAction).mockResolvedValue({
      ok: true,
      message: 'Removed from the milestone.',
    });
    const user = userEvent.setup();
    render(<Details milestone={BETA} />);

    await pick(user, 'Actions for the milestone', 'Remove from milestone');

    await waitFor(() => expect(removeTaskMilestoneAction).toHaveBeenCalledTimes(1));
    expect(sent(removeTaskMilestoneAction)).toEqual({ task: ['WR-12'], from: ['m-2'] });
    expect(setTaskMilestoneAction).not.toHaveBeenCalled();
  });

  it('keeps the dialog open with its refusal when the page behind it refreshes, and saves from the milestone it opened with again', async () => {
    const refusal = 'This task’s milestone changed in the meantime. Close this dialog to see it.';
    vi.mocked(setTaskMilestoneAction).mockResolvedValue({ ok: false, message: refusal });
    const user = userEvent.setup();
    const { rerender } = render(<Details milestone={BETA} />);

    await pick(user, 'Actions for the milestone', 'Change milestone…');
    const dialog = await screen.findByRole('dialog', { name: 'Milestone' });
    await user.click(within(dialog).getByRole('combobox', { name: 'Milestone' }));
    await user.click(screen.getByRole('option', { name: 'Alpha' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save milestone' }));
    await waitFor(() => expect(setTaskMilestoneAction).toHaveBeenCalledTimes(1));
    // A colleague moved the task to Gamma meanwhile, and the refusal refreshed the page behind.
    rerender(<Details milestone={GAMMA} />);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(refusal);
    expect(screen.getByRole('dialog', { name: 'Milestone' })).toBe(dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Save milestone' }));

    await waitFor(() => expect(setTaskMilestoneAction).toHaveBeenCalledTimes(2));
    expect(sent(setTaskMilestoneAction)).toEqual({
      task: ['WR-12'],
      from: ['m-2'],
      milestone: ['m-1'],
    });
  });

  it('stays open when the refresh takes away the row that opened it, and gives focus to its card’s heading when it closes', async () => {
    vi.mocked(setTaskMilestoneAction).mockResolvedValue({ ok: false, message: 'Changed.' });
    const user = userEvent.setup();
    const { rerender } = render(<Details milestone={BETA} />);

    await pick(user, 'Actions for the milestone', 'Change milestone…');
    const dialog = await screen.findByRole('dialog', { name: 'Milestone' });
    await user.click(within(dialog).getByRole('button', { name: 'Save milestone' }));
    await waitFor(() => expect(setTaskMilestoneAction).toHaveBeenCalledTimes(1));
    // A colleague took the task out of its milestone: the row and its menu are gone.
    rerender(<Details milestone={null} />);

    expect(screen.queryByRole('button', { name: 'Actions for the milestone' })).toBeNull();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Changed.');
    expect(within(dialog).getByRole('combobox', { name: 'Milestone' })).toHaveTextContent('Beta');
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Details' })).toHaveFocus());
  });

  it('can’t change the milestone when it’s the only one to choose', async () => {
    const user = userEvent.setup();
    render(<Details milestone={GAMMA} milestones={[GAMMA]} />);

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
