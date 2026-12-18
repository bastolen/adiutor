/**
 * @file Tests for My tasks' table: what it asks the services for (the
 * filters as the address gives them, a project only when it's one of the
 * reader's, anything else as the default), its links (the default status
 * left out, the filters kept by the search), the project menu, what an
 * empty table says, and each task's row with its project.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Actor } from '@/server/actor';
import { listMyTaskProjects, listMyTasks, type MyTaskListItem } from '@/server/tasks';

import { testTimeZone } from '../../../../tests/i18n/next-intl-mocks';
import MyTaskList from './my-task-list';

vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/tasks', () => ({ listMyTasks: vi.fn(), listMyTaskProjects: vi.fn() }));

/** Someone at a company with Work access. */
const worker = { id: 'user-1', signedInAs: null } as Actor;

/** A task as My tasks lists it. */
const TASK: MyTaskListItem = {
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
  project: { key: 'WR', name: 'Website' },
};

/**
 * Renders the table, which is an async server component.
 *
 * @param searchParams - The page's query parameters.
 */
async function renderList(searchParams: Record<string, string> = {}) {
  render(await MyTaskList({ actor: worker, searchParams }));
}

/**
 * What the service was asked for last.
 *
 * @returns Its options.
 */
const asked = () => vi.mocked(listMyTasks).mock.calls.at(-1)?.[2];

beforeEach(() => {
  vi.mocked(listMyTasks).mockReset();
  vi.mocked(listMyTasks).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });
  vi.mocked(listMyTaskProjects).mockReset();
  vi.mocked(listMyTaskProjects).mockResolvedValue([
    { key: 'AP', name: 'Apps' },
    { key: 'WR', name: 'Website' },
  ]);
});

describe('My tasks without tasks', () => {
  it('says no open task is assigned under Open, with the way to the projects', async () => {
    await renderList();

    expect(screen.getByText('No open tasks assigned to you')).toBeInTheDocument();
    expect(
      screen.getByText('Tasks assigned to you in your projects show up here until they’re done.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to your projects' })).toHaveAttribute(
      'href',
      '/projects',
    );
  });

  it('says no task is assigned under All', async () => {
    await renderList({ status: 'all' });

    expect(screen.getByText('No tasks assigned to you')).toBeInTheDocument();
    expect(
      screen.getByText('Tasks assigned to you in your projects show up here.'),
    ).toBeInTheDocument();
  });

  it.each([
    ['a search', { q: 'banner' }],
    ['a project', { project: 'WR' }],
    ['a due date', { due: 'overdue' }],
    ['the Done link', { status: 'done' }],
  ])('says nothing matches %s, without the way to the projects', async (_name, searchParams) => {
    await renderList(searchParams);

    expect(screen.getByText('No tasks match')).toBeInTheDocument();
    expect(screen.getByText('Nothing matches your search or filters.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Go to your projects' })).not.toBeInTheDocument();
  });
});

describe('My tasks’ filters', () => {
  it('asks for the filters the address gives, in the reader’s time zone', async () => {
    // The setup puts the zone back after each test.
    testTimeZone.current = 'Europe/Amsterdam';
    await renderList({ status: 'done', project: 'AP', due: 'week', q: ' banner ', sort: 'due' });

    expect(listMyTaskProjects).toHaveBeenCalledWith({ name: 'app context' }, worker);
    expect(listMyTasks).toHaveBeenCalledWith({ name: 'app context' }, worker, {
      search: 'banner',
      status: 'done',
      project: 'AP',
      due: 'week',
      timeZone: 'Europe/Amsterdam',
      sort: 'due',
      dir: 'asc',
      page: 1,
      size: 25,
    });
  });

  it('takes anything else as the default: open tasks, every project and due date', async () => {
    await renderList({ status: 'todo', project: 'XYZ', due: 'later' });

    expect(asked()).toMatchObject({ status: 'open', project: undefined, due: undefined });
    expect(screen.getByRole('button', { name: /^Project$/ })).toBeInTheDocument();
  });

  it('offers the reader’s projects by name, and keeps the filters in the links', async () => {
    await renderList({ project: 'WR' });

    expect(screen.getByRole('button', { name: /Project: Website/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Due date/ })).toBeInTheDocument();
    const statuses = screen.getByRole('navigation', { name: 'Filter tasks by status' });
    expect(within(statuses).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/tasks?project=WR',
    );
    expect(within(statuses).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(statuses).getByRole('link', { name: 'Done' })).toHaveAttribute(
      'href',
      '/tasks?status=done&project=WR',
    );
  });

  it('keeps the filters when searching, the search itself in its own field', async () => {
    await renderList({ status: 'all', project: 'AP', due: 'none', q: 'banner' });

    const search = screen.getByRole('search', { name: 'Search your tasks' });
    expect(within(search).getByRole('searchbox')).toHaveValue('banner');
    const hidden = [...search.querySelectorAll<HTMLInputElement>('input[type="hidden"]')].map(
      ({ name, value }) => [name, value],
    );
    expect(hidden).toEqual([
      ['status', 'all'],
      ['project', 'AP'],
      ['due', 'none'],
    ]);
  });
});

describe('My tasks’ rows', () => {
  it('links each task by its title, with its project, and names the table', async () => {
    vi.mocked(listMyTasks).mockResolvedValue({
      items: [
        TASK,
        {
          ...TASK,
          reference: 'AP-1',
          title: 'Check the links',
          project: { key: 'AP', name: 'Apps' },
        },
      ],
      total: 2,
      page: 1,
      size: 25,
    });

    await renderList();

    expect(
      screen.getByRole('table', { name: /^Open tasks assigned to you, sorted by/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Project' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Draw the new banner' })).toHaveAttribute(
      'href',
      '/tasks/WR-3',
    );
    expect(screen.getByRole('link', { name: 'Check the links' })).toHaveAttribute(
      'href',
      '/tasks/AP-1',
    );
    screen.getAllByRole('link', { name: 'Apps' }).forEach((link) => {
      expect(link).toHaveAttribute('href', '/projects/AP/tasks');
    });
    expect(screen.getByRole('button', { name: /Sort/ })).toBeInTheDocument();
  });

  it('names a table a search narrowed down', async () => {
    vi.mocked(listMyTasks).mockResolvedValue({ items: [TASK], total: 1, page: 1, size: 25 });

    await renderList({ q: 'banner', status: 'all' });

    expect(
      screen.getByRole('table', { name: /^All tasks assigned to you matching “banner”/ }),
    ).toBeInTheDocument();
  });
});
