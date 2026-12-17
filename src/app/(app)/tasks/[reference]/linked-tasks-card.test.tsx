/**
 * @file Tests for the Linked tasks card of a task's page: the linked tasks
 * grouped by how, as seen from this task (what blocks it first), each as a
 * line with its status and assignees; nothing for a reader who can't link
 * one while there are none; Link a task and Remove only for whoever may, the
 * dialog offering each kind with Related first, until the task holds as
 * many links as it may.
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { MAX_TASK_LINKS } from '@/lib/input-rules';
import type { TaskLinkedView, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import LinkedTasksCard from './linked-tasks-card';

vi.mock('./link-actions', () => ({
  linkTaskAction: vi.fn(),
  unlinkTaskAction: vi.fn(),
  linkRequestAction: vi.fn(),
  unlinkRequestAction: vi.fn(),
}));

/** Today, for what's overdue. */
const TODAY = '2026-12-16';

/** A task linked each way: one blocking this task, one it blocks, one related. */
const LINKS: TaskLinkedView[] = [
  {
    kind: 'blocked_by',
    reference: 'WR-3',
    title: 'Get the logo approved',
    status: 'in_progress',
    priority: 'normal',
    dueOn: null,
    assignees: [{ userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null }],
  },
  {
    kind: 'blocks',
    reference: 'WR-20',
    title: 'Announce the new website',
    status: 'todo',
    priority: 'normal',
    dueOn: null,
    assignees: [],
  },
  {
    kind: 'related',
    reference: 'WR-7',
    title: 'Update the brochure',
    status: 'done',
    priority: 'low',
    dueOn: null,
    assignees: [],
  },
];

/**
 * A task as its page loads it.
 *
 * @param links - Its links.
 * @returns The task.
 */
function taskOf(links: TaskLinkedView[] = LINKS): TaskView {
  return {
    reference: 'WR-12',
    project: { key: 'WR', name: 'Website relaunch', archived: false },
    links,
  } as TaskView;
}

describe('LinkedTasksCard', () => {
  it('groups the linked tasks by how, what blocks this task first', () => {
    render(<LinkedTasksCard task={taskOf()} today={TODAY} changes={false} />);

    expect(screen.getByRole('heading', { level: 2, name: 'Linked tasks' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Blocked by',
      'Blocks',
      'Related',
    ]);
    const blockedBy = within(screen.getByRole('list', { name: 'Blocked by' }));
    expect(blockedBy.getByRole('link', { name: 'WR-3' })).toHaveAttribute('href', '/tasks/WR-3');
    expect(blockedBy.getByRole('listitem')).toHaveTextContent('Get the logo approved');
    expect(blockedBy.getByRole('listitem')).toHaveTextContent('Assigned to Sam Support');
    expect(screen.getByRole('list', { name: 'Related' })).toHaveTextContent('Done');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows nothing to a reader who can’t link one while there are none, and leaves out empty groups', () => {
    const { container, rerender } = render(
      <LinkedTasksCard task={taskOf([])} today={TODAY} changes={false} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<LinkedTasksCard task={taskOf([])} today={TODAY} changes />);
    expect(screen.getByText('No linked tasks yet.')).toBeInTheDocument();
    rerender(<LinkedTasksCard task={taskOf(LINKS.slice(2))} today={TODAY} changes={false} />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Related',
    ]);
  });

  it('gives whoever may change it Link a task, with each kind, and a Remove per link', async () => {
    render(<LinkedTasksCard task={taskOf()} today={TODAY} changes />);

    expect(screen.getByRole('button', { name: 'Remove the link to WR-20' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Remove the link/ })).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Link a task' }));
    const dialog = screen.getByRole('dialog', { name: 'Link a task' });
    expect(within(dialog).getByRole('textbox', { name: 'Task number' })).toBeRequired();
    expect(within(dialog).getByText('For example WR-12.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Link' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Related to this task',
      'This task blocks it',
      'This task is blocked by it',
    ]);
  });

  it('says a task is full instead of offering another link', () => {
    const many = Array.from({ length: MAX_TASK_LINKS }, (_, index) => ({
      ...LINKS[2],
      reference: `WR-${index + 30}`,
    })) as TaskLinkedView[];
    render(<LinkedTasksCard task={taskOf(many)} today={TODAY} changes />);

    expect(
      screen.getByText(`This task is linked to ${MAX_TASK_LINKS} tasks, as many as a task may be.`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link a task' })).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Gekoppelde taken', 'Geblokkeerd door'],
    ['es-ES', 'Tareas vinculadas', 'Bloqueada por'],
  ] as const)('speaks %s', (locale, title, group) => {
    renderInLocale(locale, <LinkedTasksCard task={taskOf()} today={TODAY} changes={false} />);

    expect(screen.getByRole('heading', { level: 2, name: title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: group })).toBeInTheDocument();
  });
});
