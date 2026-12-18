/**
 * @file Tests for the Linked tasks section of a task's Description card: the
 * linked tasks grouped by how, as seen from this task (what blocks it
 * first), each as a line with its status and assignees, and how many there
 * are beside its name; nothing while there are none, whoever reads it;
 * "Link task" and each line's "⋯" menu (Remove link) only for whoever may,
 * the dialog offering each kind with Related first, until the task holds as
 * many links as it may.
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { MAX_TASK_LINKS } from '@/lib/input-rules';
import type { TaskLinkedView, TaskView } from '@/server/tasks';

import renderInLocale from '../../../../../tests/i18n/render';
import LinkedTasksSection from './linked-tasks-section';
import { TaskSections } from './task-sections';

// The Add menu's milestone and label dialogs send their changes through these.
vi.mock('./actions', () => ({
  changeTaskLabelsAction: vi.fn(),
  removeTaskMilestoneAction: vi.fn(),
  setTaskMilestoneAction: vi.fn(),
}));

vi.mock('./link-actions', () => ({
  linkTaskAction: vi.fn(),
  unlinkTaskAction: vi.fn(),
  linkRequestAction: vi.fn(),
  unlinkRequestAction: vi.fn(),
}));

// The page's Add menu, beside the sections, offers an existing task as a subtask.
vi.mock('./subtask-actions', () => ({
  addSubtaskAction: vi.fn(),
  createSubtaskAction: vi.fn(),
  removeSubtaskAction: vi.fn(),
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

/**
 * The section, as the page has it inside `TaskSections`.
 *
 * @param links - The task's links.
 * @param changes - Whether the reader may link and unlink tasks.
 * @returns The element.
 */
const section = (links: TaskLinkedView[] = LINKS, changes = false): ReactElement => (
  <TaskSections>
    <LinkedTasksSection task={taskOf(links)} today={TODAY} changes={changes} />
  </TaskSections>
);

describe('LinkedTasksSection', () => {
  it('groups the linked tasks by how, what blocks this task first, and says how many', () => {
    render(section());

    const group = screen.getByRole('group', { name: 'Linked tasks' });
    const heading = within(group).getByRole('button', { name: /^Linked tasks/ });
    expect(heading).toHaveAttribute('aria-expanded', 'true');
    expect(heading).toHaveTextContent('3');
    expect(
      within(group)
        .getAllByRole('heading', { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(['Blocked by', 'Blocks', 'Related']);
    const blockedBy = within(screen.getByRole('list', { name: 'Blocked by' }));
    expect(blockedBy.getByRole('link', { name: 'WR-3' })).toHaveAttribute('href', '/tasks/WR-3');
    expect(blockedBy.getByRole('listitem')).toHaveTextContent('Get the logo approved');
    expect(blockedBy.getByRole('listitem')).toHaveTextContent('Assigned to Sam Support');
    expect(screen.getByRole('list', { name: 'Related' })).toHaveTextContent('Done');
    // A reader who may not change the links can only fold the section.
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('shows nothing while there are none, whoever reads it, and leaves out empty groups', () => {
    const { container, rerender } = render(section([]));
    expect(container).toBeEmptyDOMElement();
    rerender(section([], true));
    expect(container).toBeEmptyDOMElement();
    rerender(section(LINKS.slice(2)));
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'Related',
    ]);
  });

  it('gives whoever may change it Link task, with each kind, and a menu per link', async () => {
    const user = userEvent.setup();
    render(section(LINKS, true));

    expect(screen.getAllByRole('button', { name: /^Actions for WR-/ })).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Actions for WR-20' }));
    expect(screen.getAllByRole('menuitem').map((entry) => entry.textContent)).toEqual([
      'Remove link',
    ]);
    await user.keyboard('{Escape}');

    const link = screen.getByRole('button', { name: 'Link task' });
    await user.click(link);
    const dialog = await screen.findByRole('dialog', { name: 'Link a task' });
    expect(within(dialog).getByRole('textbox', { name: 'Task number' })).toBeRequired();
    expect(within(dialog).getByText('For example WR-12.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('combobox', { name: 'Link' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Related to this task',
      'This task blocks it',
      'This task is blocked by it',
    ]);
    await user.keyboard('{Escape}');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(link).toHaveFocus());
  });

  it('says a task is full instead of offering another link', () => {
    const many = Array.from({ length: MAX_TASK_LINKS }, (_, index) => ({
      ...LINKS[2],
      reference: `WR-${index + 30}`,
    })) as TaskLinkedView[];
    render(section(many, true));

    expect(
      screen.getByText(`This task is linked to ${MAX_TASK_LINKS} tasks, as many as a task may be.`),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link task' })).not.toBeInTheDocument();
  });

  it.each([
    ['nl-NL', 'Gekoppelde taken', 'Geblokkeerd door'],
    ['es-ES', 'Tareas vinculadas', 'Bloqueada por'],
  ] as const)('speaks %s', (locale, title, group) => {
    renderInLocale(locale, section());

    expect(screen.getByRole('group', { name: title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: group })).toBeInTheDocument();
  });
});
