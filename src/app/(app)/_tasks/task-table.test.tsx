/**
 * @file Tests for the head and rows of a table of tasks, shared by a
 * project's Tasks table and My tasks: the columns and which one is sorted,
 * a task's row (its title as the link to it, its number, a subtask's
 * parent, labels, due date and where a search found it), who it's assigned to in a project's own
 * table, and its project in a table across projects, linking to the
 * project's Tasks table, under the number and in a column of its own from
 * 1536px.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { TableLinks } from '@/lib/tables/page-url';
import type { TaskSort } from '@/lib/tables/tables';
import type { MyTaskProject, TaskPerson } from '@/server/tasks';

import { TaskTableHead, TaskTableRow, type TaskTableItem } from './task-table';

/** A task as a table lists it, without who it's assigned to (as My tasks has it). */
const TASK: TaskTableItem = {
  reference: 'WR-3',
  title: 'Draw the new banner',
  status: 'in_progress',
  priority: 'high',
  dueOn: '2000-01-03',
  parent: null,
  createdAt: new Date('2026-12-01T09:00:00Z'),
  lastActivityAt: new Date('2026-12-02T09:00:00Z'),
  milestone: null,
  labels: [],
  found: null,
};

/** A table's links sorted by priority, the highest first: all the head reads of them. */
const SORTED_BY_PRIORITY = {
  /**
   * Which way the table is sorted by the given columns.
   *
   * @param keys - The sorts a column stands for.
   * @returns Descending for the priority, nothing for the others.
   */
  ariaSort: (...keys: TaskSort[]) => (keys.includes('priority') ? 'descending' : undefined),
} as TableLinks<TaskSort>;

/**
 * Someone a task is assigned to.
 *
 * @param name - Their name, or `null` for none.
 * @param staff - Whether they're on the staff.
 * @returns The person, as someone at a company reads them.
 */
const person = (name: string | null, staff = false): TaskPerson => ({
  userId: null,
  name,
  staff,
  isViewer: false,
  picture: null,
});

/**
 * Renders a table with the head and one row.
 *
 * @param options - What the table shows.
 * @param options.task - The task.
 * @param options.project - Its project, for a table across projects.
 */
function renderTable({
  task = TASK,
  project = undefined,
}: { task?: TaskTableItem; project?: MyTaskProject } = {}) {
  render(
    <table>
      <TaskTableHead
        table={SORTED_BY_PRIORITY}
        withProject={project !== undefined}
        withAssignees={task.assignees !== undefined}
      />
      <tbody>
        <TaskTableRow task={task} project={project} today="2000-01-05" />
      </tbody>
    </table>,
  );
}

describe('TaskTableHead', () => {
  it('names the columns and marks the sorted one', () => {
    renderTable();

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Task',
      'Status',
      'Priority',
      'Due',
      'Last activity',
      'Open',
    ]);
    expect(screen.getByRole('columnheader', { name: 'Priority' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    expect(screen.getByRole('columnheader', { name: 'Task' })).not.toHaveAttribute('aria-sort');
  });

  it('adds the Assigned to column before the last activity, from tablet width, in a project', () => {
    renderTable({ task: { ...TASK, assignees: [] } });

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Task',
      'Status',
      'Priority',
      'Due',
      'Assigned to',
      'Last activity',
      'Open',
    ]);
    expect(screen.getByRole('columnheader', { name: 'Assigned to' })).toHaveClass(
      'hidden',
      'md:table-cell',
    );
    // The due date gives up its column until 1536px, so the title keeps its room at 1280px.
    expect(screen.getByRole('columnheader', { name: 'Due' })).toHaveClass(
      'hidden',
      '2xl:table-cell',
    );
    expect(screen.getByRole('columnheader', { name: 'Due' })).not.toHaveClass('xl:table-cell');
  });

  it('shows the due date in a column from 1280px, under the title below, without assignees', () => {
    renderTable();

    expect(screen.getByRole('columnheader', { name: 'Due' })).toHaveClass(
      'hidden',
      'xl:table-cell',
    );
    const column = screen.getByText('Overdue: Mon, Jan 3, 2000');
    const underTitle = screen.getByText('Overdue: due Mon, Jan 3, 2000');
    expect(column.closest('td')).toHaveClass('hidden', 'xl:table-cell');
    expect(underTitle.closest('.mt-1')).toHaveClass('xl:hidden');
  });

  it('moves the due date under the title until 1536px beside the assignees', () => {
    renderTable({ task: { ...TASK, assignees: [] } });

    const column = screen.getByText('Overdue: Mon, Jan 3, 2000');
    const underTitle = screen.getByText('Overdue: due Mon, Jan 3, 2000');
    expect(column.closest('td')).toHaveClass('hidden', '2xl:table-cell');
    expect(underTitle.closest('.mt-1')).toHaveClass('2xl:hidden');
    expect(underTitle.closest('.mt-1')).not.toHaveClass('xl:hidden');
    // Beside a sidebar at 1024px the table fits only if the date under the title may wrap.
    expect(underTitle).not.toHaveClass('whitespace-nowrap');
    expect(column).toHaveClass('whitespace-nowrap');
  });

  it('adds the Project column after the task, from 1536px, across projects', () => {
    renderTable({ project: { key: 'WR', name: 'Website' } });

    const project = screen.getByRole('columnheader', { name: 'Project' });
    expect(project).toHaveClass('hidden', '2xl:table-cell');
    expect(screen.getAllByRole('columnheader')[1]).toBe(project);
  });
});

describe('TaskTableRow', () => {
  it('links the task by its title, with its number, labels and due date', () => {
    renderTable();

    expect(screen.getByRole('link', { name: 'Draw the new banner' })).toHaveAttribute(
      'href',
      '/tasks/WR-3',
    );
    expect(screen.getByText('WR-3')).toBeInTheDocument();
    // In their columns, and under the title on a phone.
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('High').length).toBeGreaterThan(0);
    expect(screen.getByText('Overdue: Mon, Jan 3, 2000')).toBeInTheDocument();
    // A project's own table names no project.
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('names a subtask’s parent beside its number, as a link of its own', () => {
    renderTable({ task: { ...TASK, parent: 'WR-1' } });

    expect(screen.getByText('Subtask of', { exact: false })).toHaveTextContent('Subtask of WR-1');
    expect(screen.getByRole('link', { name: 'WR-1' })).toHaveAttribute('href', '/tasks/WR-1');
  });

  it('says when a task has no due date, and where a search found it', () => {
    renderTable({
      task: {
        ...TASK,
        dueOn: null,
        found: { place: 'description', author: null, excerpt: [{ text: 'banner', match: true }] },
      },
    });

    expect(screen.getByText('No due date')).toHaveClass('sr-only');
    expect(screen.getByText('In the description:', { exact: false })).toBeInTheDocument();
  });

  it('shows who it’s assigned to as avatars, their names for screen readers', () => {
    renderTable({
      task: {
        ...TASK,
        assignees: [person('Sam Support', true), person('Casey Client'), person(null)],
      },
    });

    // In their column, and under the title on a phone; each avatar names its person on hover.
    const [, , , , cell] = within(screen.getAllByRole('row')[1] as HTMLElement).getAllByRole(
      'cell',
    );
    expect(cell).toHaveClass('hidden', 'md:table-cell');
    expect(
      within(cell as HTMLElement).getByText('Sam Support, Casey Client, and Someone'),
    ).toHaveClass('sr-only');
    expect(screen.getByText('Assigned to Sam Support, Casey Client, and Someone')).toHaveClass(
      'sr-only',
    );
    expect(within(cell as HTMLElement).getByTitle('Casey Client')).toBeInTheDocument();
    // The avatars are a copy of the row's link, out of the keyboard's and screen readers' way.
    const copies = screen.getAllByTitle('Sam Support').map((avatar) => avatar.closest('a'));
    expect(copies).toHaveLength(2);
    copies.forEach((copy) => {
      expect(copy).toHaveAttribute('href', '/tasks/WR-3');
      expect(copy).toHaveAttribute('tabindex', '-1');
      expect(copy).toHaveAttribute('aria-hidden', 'true');
    });
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('says when a task in a project’s table is assigned to nobody', () => {
    renderTable({ task: { ...TASK, assignees: [] } });

    expect(screen.getByText('Not assigned')).toHaveClass('sr-only');
    expect(screen.queryByText(/^Assigned to /)).not.toBeInTheDocument();
  });

  it('links its project to the project’s tasks, under the number and in its own column', () => {
    renderTable({ project: { key: 'WR', name: 'Website' } });

    const links = screen.getAllByRole('link', { name: 'Website' });
    expect(links).toHaveLength(2);
    links.forEach((link) => {
      expect(link).toHaveAttribute('href', '/projects/WR/tasks');
      // Above the link that covers the row, so it's a target of its own.
      expect(link).toHaveClass('relative', 'z-10');
    });
    // Under the number below 1536px, and in the Project column, with the key, from there on.
    expect(links[0]?.parentElement).toHaveClass('2xl:hidden');
    const [, cell] = within(screen.getAllByRole('row')[1] as HTMLElement).getAllByRole('cell');
    expect(cell).toHaveClass('hidden', '2xl:table-cell');
    expect(within(cell as HTMLElement).getByText('WR')).toBeInTheDocument();
    expect(within(cell as HTMLElement).getByRole('link')).toBe(links[1]);
  });
});
