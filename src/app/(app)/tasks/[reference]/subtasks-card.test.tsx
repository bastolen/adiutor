/**
 * @file Tests for the Subtasks card of a task's page: each subtask by its
 * number (a link to its page) and title, with its status, due date and who
 * it's assigned to; how many are done, leaving the cancelled ones out;
 * nothing for a subtask, nor for a reader who can't add one while there are
 * none; and the controls that add and remove subtasks only for whoever may,
 * until the task holds as many as it may.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { MAX_SUBTASKS } from '@/lib/input-rules';
import type { TaskSubtaskView, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import SubtasksCard from './subtasks-card';

vi.mock('./subtask-actions', () => ({
  addSubtaskAction: vi.fn(),
  createSubtaskAction: vi.fn(),
  removeSubtaskAction: vi.fn(),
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

describe('SubtasksCard', () => {
  it('lists each subtask with its status, due date and assignees, and how many are done', () => {
    render(<SubtasksCard task={taskOf()} today={TODAY} changes={false} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Subtasks' })).toBeInTheDocument();
    // The cancelled one doesn't count.
    expect(screen.getByText('1 of 2 done')).toBeInTheDocument();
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
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('shows nothing for a subtask, nor to a reader who can’t add one while there are none', () => {
    const { container, rerender } = render(
      <SubtasksCard
        task={taskOf({ parent: { reference: 'WR-1', title: 'Relaunch' }, subtasks: [] })}
        today={TODAY}
        changes
      />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<SubtasksCard task={taskOf({ subtasks: [] })} today={TODAY} changes={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('gives whoever may change it the controls that add and remove subtasks', () => {
    render(<SubtasksCard task={taskOf({ subtasks: [] })} today={TODAY} changes />);

    expect(screen.getByText('No subtasks yet.')).toBeInTheDocument();
    expect(screen.queryByText(/done$/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add existing task' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'New subtask' })).toBeRequired();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add with details' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks/new?parent=WR-12',
    );
  });

  it('names the subtask each Remove takes off', () => {
    render(<SubtasksCard task={taskOf()} today={TODAY} changes />);

    expect(
      screen.getAllByRole('button', { name: /^Remove/ }).map((button) => button.textContent),
    ).toEqual(['Remove', 'Remove', 'Remove']);
    expect(
      screen.getByRole('button', { name: 'Remove WR-14 from the subtasks' }),
    ).toBeInTheDocument();
  });

  it('says a task is full instead of offering to add another', () => {
    const many = Array.from({ length: MAX_SUBTASKS }, (_, index) => ({
      ...SUBTASKS[1],
      reference: `WR-${index + 20}`,
    })) as TaskSubtaskView[];
    render(<SubtasksCard task={taskOf({ subtasks: many })} today={TODAY} changes />);

    expect(
      screen.getByText(`This task has ${MAX_SUBTASKS} subtasks, as many as a task may have.`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add existing task' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Remove WR-/ })).toHaveLength(MAX_SUBTASKS);
  });

  it.each([
    ['nl-NL', 'Subtaken', '1 van 2 klaar'],
    ['es-ES', 'Subtareas', '1 de 2 hechas'],
  ] as const)('speaks %s', (locale, title, progress) => {
    renderInLocale(locale, <SubtasksCard task={taskOf()} today={TODAY} changes={false} />);

    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByText(progress)).toBeInTheDocument();
  });
});
