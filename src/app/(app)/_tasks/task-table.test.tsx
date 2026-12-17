/**
 * @file Tests for the head and rows of a table of tasks, shared by a
 * project's Tasks table and My tasks: the columns and which one is sorted,
 * a task's row (its title as the link to it, its number, labels, due date
 * and where a search found it), and its project in a table across projects,
 * linking to the project's Tasks table, under the number and in a column of
 * its own from 1536px.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { TableLinks } from '@/lib/tables/page-url';
import type { TaskSort } from '@/lib/tables/tables';
import type { MyTaskProject, TaskListItem } from '@/server/tasks';

import { TaskTableHead, TaskTableRow } from './task-table';

/** A task as a table lists it. */
const TASK: TaskListItem = {
  reference: 'WR-3',
  title: 'Draw the new banner',
  status: 'in_progress',
  priority: 'high',
  dueOn: '2000-01-03',
  createdAt: new Date('2026-12-01T09:00:00Z'),
  lastActivityAt: new Date('2026-12-02T09:00:00Z'),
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
 * Renders a table with the head and one row.
 *
 * @param options - What the table shows.
 * @param options.task - The task.
 * @param options.project - Its project, for a table across projects.
 */
function renderTable({
  task = TASK,
  project = undefined,
}: { task?: TaskListItem; project?: MyTaskProject } = {}) {
  render(
    <table>
      <TaskTableHead table={SORTED_BY_PRIORITY} withProject={project !== undefined} />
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
