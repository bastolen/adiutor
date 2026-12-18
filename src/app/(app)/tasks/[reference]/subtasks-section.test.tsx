/**
 * @file Tests for the Subtasks section of a task's Description card: each
 * subtask by its number (a link to its page) and title, with its status, due
 * date and who it's assigned to; how many are done beside its name, leaving
 * the cancelled ones out, and folded at first once none is left to do;
 * nothing for a subtask, nor while there are none and its form is closed;
 * and "Add subtask" and each line's "⋯" menu only for whoever may, until the
 * task holds as many as it may.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MAX_SUBTASKS } from '@/lib/input-rules';
import type { TaskSubtaskView, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import SubtasksSection from './subtasks-section';
import { TaskSections } from './task-sections';

// The Add menu's milestone and label dialogs send their changes through these.
vi.mock('./actions', () => ({
  changeTaskLabelsAction: vi.fn(),
  removeTaskMilestoneAction: vi.fn(),
  setTaskMilestoneAction: vi.fn(),
}));

vi.mock('./subtask-actions', () => ({
  addSubtaskAction: vi.fn(),
  createSubtaskAction: vi.fn(),
  removeSubtaskAction: vi.fn(),
}));

// The page's Add menu, beside the sections, links tasks too.
vi.mock('./link-actions', () => ({
  linkTaskAction: vi.fn(),
  unlinkTaskAction: vi.fn(),
  linkRequestAction: vi.fn(),
  unlinkRequestAction: vi.fn(),
}));

/** Today, for what's overdue. */
const TODAY = '2026-12-16';

/** Three subtasks: one done and overdue-proof, one open and overdue, one cancelled. */
const SUBTASKS: TaskSubtaskView[] = [
  {
    reference: 'WR-13',
    title: 'Pick the photos',
    status: 'done',
    priority: 'normal',
    dueOn: '2026-12-10',
    assignees: [
      { userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null },
      { userId: null, name: 'Casey Client', staff: false, isViewer: true, picture: null },
    ],
  },
  {
    reference: 'WR-14',
    title: 'Ask for the copy',
    status: 'in_progress',
    priority: 'high',
    dueOn: '2026-12-12',
    assignees: [],
  },
  {
    reference: 'WR-15',
    title: 'Translate it',
    status: 'cancelled',
    priority: 'normal',
    dueOn: null,
    assignees: [],
  },
];

/**
 * A task as its page loads it.
 *
 * @param task - What differs from a task of its own with the three subtasks.
 * @returns The task.
 */
function taskOf(task: Partial<TaskView> = {}): TaskView {
  return {
    reference: 'WR-12',
    project: { key: 'WR', name: 'Website relaunch', archived: false },
    parent: null,
    subtasks: SUBTASKS,
    ...task,
  } as TaskView;
}

/**
 * The section inside what the page puts around it.
 *
 * @param task - What differs from a task of its own with the three subtasks.
 * @param changes - Whether the reader may add and remove subtasks.
 * @returns The element.
 */
const section = (task: Partial<TaskView> = {}, changes = false): ReactElement => (
  <TaskSections>
    <SubtasksSection task={taskOf(task)} today={TODAY} changes={changes} />
  </TaskSections>
);

describe('SubtasksSection', () => {
  it('lists each subtask with its status, due date and assignees, and how many are done', () => {
    render(section());

    const group = screen.getByRole('group', { name: 'Subtasks' });
    // The cancelled one doesn't count.
    expect(within(group).getByText('1 of 2 done')).toBeInTheDocument();
    expect(within(group).getByRole('button', { name: /^Subtasks/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const items = within(screen.getByRole('list', { name: 'Subtasks' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    const [first, second] = items;
    expect(within(first as HTMLElement).getByRole('link', { name: 'WR-13' })).toHaveAttribute(
      'href',
      '/tasks/WR-13',
    );
    expect(first).toHaveTextContent('Pick the photos');
    expect(first).toHaveTextContent('Done');
    expect(first).toHaveTextContent('Assigned to Sam Support and Casey Client');
    // A done subtask isn't overdue; an open one past its date is.
    expect(first).not.toHaveTextContent('Overdue');
    expect(second).toHaveTextContent('In progress');
    expect(second).toHaveTextContent(/overdue/i);
    // Only read: the heading that folds, nothing else.
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('starts folded once none is left to do', () => {
    render(section({ subtasks: [SUBTASKS[0], SUBTASKS[2]] as TaskSubtaskView[] }));

    expect(screen.getByRole('button', { name: /^Subtasks/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows nothing for a subtask, nor while there are none and its form is closed', () => {
    const { container, rerender } = render(
      section({ parent: { reference: 'WR-1', title: 'Relaunch' }, subtasks: [] }, true),
    );
    expect(container).toBeEmptyDOMElement();
    rerender(section({ subtasks: [] }, true));
    expect(container).toBeEmptyDOMElement();
    rerender(section({ subtasks: [] }, false));
    expect(container).toBeEmptyDOMElement();
  });

  it('gives whoever may change it Add subtask, which opens the form, and a menu per line', async () => {
    const user = userEvent.setup();
    render(section({}, true));

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add subtask' }));
    expect(screen.getByRole('textbox', { name: 'New subtask' })).toHaveFocus();
    expect(screen.getByRole('textbox', { name: 'New subtask' })).toBeRequired();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add with details' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks/new?parent=WR-12',
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    expect(screen.getAllByRole('button', { name: /^Actions for WR-/ })).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Actions for WR-14' }));
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Remove from this task',
    ]);
  });

  it('says a task is full instead of offering to add another', () => {
    const many = Array.from({ length: MAX_SUBTASKS }, (_, index) => ({
      ...SUBTASKS[1],
      reference: `WR-${index + 20}`,
    })) as TaskSubtaskView[];
    render(section({ subtasks: many }, true));

    expect(
      screen.getByText(`This task has ${MAX_SUBTASKS} subtasks, as many as a task may have.`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add subtask' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Actions for WR-/ })).toHaveLength(MAX_SUBTASKS);
  });

  it.each([
    ['nl-NL', 'Subtaken', '1 van 2 klaar'],
    ['es-ES', 'Subtareas', '1 de 2 hechas'],
  ] as const)('speaks %s', (locale, title, progress) => {
    renderInLocale(locale, section());

    expect(screen.getByRole('group', { name: title })).toBeInTheDocument();
    expect(screen.getByText(progress)).toBeInTheDocument();
  });
});
