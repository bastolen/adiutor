/**
 * @file Tests for a project's Tasks table: what it asks the service for
 * (the filters as the address gives them, an assignee only when its menu
 * offers it, one status too, anything else as the default), its links (the
 * default status left out, the filters kept by the search),
 * who gets "New task", what an empty table says, and each task's row: its
 * title as the link to it, its number, where a search found it and its due
 * date, overdue or none.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectPermission } from '@/lib/authz/projects';
import type { Actor } from '@/server/actor';
import { listTaskAssigneeChoices, listTasks, type TaskListItem } from '@/server/tasks';

import { testTimeZone } from '../../../../../../tests/i18n/next-intl-mocks';
import TaskList from './task-list';

vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/tasks', () => ({ listTasks: vi.fn(), listTaskAssigneeChoices: vi.fn() }));

/** Someone at a company with Work access. */
const worker = { id: 'user-1', signedInAs: null } as Actor;

/** What someone who works on the project may do there. */
const WORKS: ProjectPermission[] = ['project:view', 'project:comment', 'project:work'];

/** What someone who only reads the project may do there. */
const READS: ProjectPermission[] = ['project:view'];

/** A task as the table lists it. */
const TASK: TaskListItem = {
  reference: 'WR-3',
  title: 'Draw the new banner',
  status: 'in_progress',
  priority: 'high',
  dueOn: '2000-01-03',
  parent: null,
  createdAt: new Date('2026-12-01T09:00:00Z'),
  lastActivityAt: new Date('2026-12-02T09:00:00Z'),
  assignees: [],
  milestone: null,
  labels: [],
  found: null,
};

/**
 * Renders the table of the project "WR", which is an async server component.
 *
 * @param options - What differs from someone who works on an active project.
 * @param options.searchParams - The page's query parameters.
 * @param options.permissions - What the reader may do there.
 * @param options.archived - Whether the project is archived.
 * @param options.actor - The reader.
 */
async function renderList({
  searchParams = {},
  permissions = WORKS,
  archived = false,
  actor = worker,
}: {
  searchParams?: Record<string, string>;
  permissions?: ProjectPermission[];
  archived?: boolean;
  actor?: Actor;
} = {}) {
  render(
    await TaskList({
      projectKey: 'WR',
      archived,
      permissions: new Set(permissions),
      actor,
      searchParams,
    }),
  );
}

/**
 * The links to the new-task form.
 *
 * @returns The links.
 */
const newTaskLinks = () => screen.queryAllByRole('link', { name: 'New task' });

/**
 * What the service was asked for last.
 *
 * @returns Its options.
 */
const asked = () => vi.mocked(listTasks).mock.calls.at(-1)?.[3];

beforeEach(() => {
  vi.mocked(listTasks).mockReset();
  vi.mocked(listTasks).mockResolvedValue({ items: [], total: 0, page: 1, size: 25 });
  vi.mocked(listTaskAssigneeChoices).mockReset();
  vi.mocked(listTaskAssigneeChoices).mockResolvedValue({
    mayBeAssigned: true,
    people: [{ key: 'key-ann', name: 'Ann Support' }],
  });
});

describe('the Tasks table without tasks', () => {
  it('invites someone who works on the project to create a task under Open', async () => {
    await renderList();

    expect(screen.getByText('No open tasks yet')).toBeInTheDocument();
    expect(
      screen.getByText('Create a task and it shows up here until it’s done.'),
    ).toBeInTheDocument();
    // One beside the status links, one in the empty table.
    expect(newTaskLinks()).toHaveLength(2);
    newTaskLinks().forEach((link) =>
      expect(link).toHaveAttribute('href', '/projects/WR/tasks/new'),
    );
  });

  it('says there are no tasks yet under All', async () => {
    await renderList({ searchParams: { status: 'all' }, permissions: READS });

    expect(screen.getByText('No tasks yet')).toBeInTheDocument();
    expect(screen.getByText('Tasks show up here once someone creates one.')).toBeInTheDocument();
  });

  it.each([
    ['a search', { q: 'banner' }],
    ['a priority', { priority: 'high' }],
    ['a due date', { due: 'overdue' }],
    ['an assignee', { assignee: 'none' }],
    ['the Done link', { status: 'done' }],
    ['one status', { status: 'in_review' }],
  ])('says nothing matches %s, without inviting a task there', async (_name, searchParams) => {
    await renderList({ searchParams });

    expect(screen.getByText('No tasks match')).toBeInTheDocument();
    expect(screen.getByText('Nothing matches your search or filters.')).toBeInTheDocument();
    // Only the one beside the status links.
    expect(newTaskLinks()).toHaveLength(1);
  });

  it.each([
    ['who only reads the project', { permissions: READS }],
    ['in an archived project', { archived: true }],
    [
      'while a staff member is signed in as them',
      { actor: { ...worker, signedInAs: { id: 'staff-1' } } as unknown as Actor },
    ],
  ])('offers no new task to someone %s', async (_name, options) => {
    await renderList(options);

    expect(newTaskLinks()).toHaveLength(0);
    expect(screen.getByText('Tasks that are still worked on show up here.')).toBeInTheDocument();
  });
});

describe('the Tasks table’s filters', () => {
  it('asks for the filters the address gives, in the reader’s time zone', async () => {
    // The setup puts the zone back after each test.
    testTimeZone.current = 'Europe/Amsterdam';
    await renderList({
      searchParams: {
        status: 'done',
        priority: 'low',
        due: 'week',
        assignee: 'key-ann',
        q: ' banner ',
        sort: 'due',
      },
    });

    expect(listTaskAssigneeChoices).toHaveBeenCalledWith({ name: 'app context' }, worker, 'WR');
    expect(listTasks).toHaveBeenCalledWith({ name: 'app context' }, worker, 'WR', {
      search: 'banner',
      status: 'done',
      priority: 'low',
      due: 'week',
      assignee: 'key-ann',
      timeZone: 'Europe/Amsterdam',
      sort: 'due',
      dir: 'asc',
      page: 1,
      size: 25,
    });
  });

  it('takes anything else as the default: open tasks, every priority, due date and assignee', async () => {
    await renderList({
      searchParams: { status: 'later', priority: 'urgent', due: 'later', assignee: 'key-zoe' },
    });

    expect(asked()).toMatchObject({
      status: 'open',
      priority: undefined,
      due: undefined,
      assignee: undefined,
    });
  });

  it.each([
    ['Me', 'me', 'Assignee: Me'],
    ['Not assigned', 'none', 'Assignee: Not assigned'],
    ['someone a task is assigned to, by their key', 'key-ann', 'Assignee: Ann Support'],
  ])('filters by %s', async (_name, assignee, button) => {
    await renderList({ searchParams: { assignee } });

    expect(asked()).toMatchObject({ assignee });
    expect(screen.getByRole('button', { name: button })).toBeInTheDocument();
  });

  it('offers no "Me" to someone who doesn’t work on the project', async () => {
    vi.mocked(listTaskAssigneeChoices).mockResolvedValue({ mayBeAssigned: false, people: [] });
    await renderList({ searchParams: { assignee: 'me' }, permissions: READS });

    expect(asked()).toMatchObject({ assignee: undefined });
    expect(screen.getByRole('button', { name: 'Assignee' })).toBeInTheDocument();
  });

  it('shows one status, which no status link is, with a caption for it', async () => {
    vi.mocked(listTasks).mockResolvedValue({ items: [TASK], total: 1, page: 1, size: 25 });
    await renderList({ searchParams: { status: 'in_review', assignee: 'none' } });

    expect(asked()).toMatchObject({ status: 'in_review' });
    expect(screen.getByRole('table', { name: /^Tasks in review, sorted by/ })).toBeInTheDocument();
    const statuses = screen.getByRole('navigation', { name: 'Filter tasks by status' });
    expect(within(statuses).queryByRole('link', { current: 'page' })).toBeNull();
    expect(within(statuses).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?assignee=none',
    );
  });

  it('leaves the default status out of its links, and keeps the filters in them', async () => {
    await renderList({ searchParams: { priority: 'high' } });

    const statuses = screen.getByRole('navigation', { name: 'Filter tasks by status' });
    expect(within(statuses).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?priority=high',
    );
    expect(within(statuses).getByRole('link', { name: 'Open' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(statuses).getByRole('link', { name: 'Done' })).toHaveAttribute(
      'href',
      '/projects/WR/tasks?status=done&priority=high',
    );
    expect(screen.getByRole('button', { name: /Priority: High/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Due date/ })).toBeInTheDocument();
  });

  it('links to the board with the filters, but not the status, kept', async () => {
    await renderList({ searchParams: { status: 'done', priority: 'high', assignee: 'me' } });

    const views = screen.getByRole('navigation', { name: 'View tasks as' });
    expect(within(views).getByRole('link', { name: 'List' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(views).getByRole('link', { name: 'Board' })).toHaveAttribute(
      'href',
      '/projects/WR/board?priority=high&assignee=me',
    );
  });

  it('keeps the filters when searching, the search itself in its own field', async () => {
    await renderList({ searchParams: { status: 'all', due: 'none', assignee: 'me', q: 'banner' } });

    const search = screen.getByRole('search', { name: 'Search tasks' });
    expect(within(search).getByRole('searchbox')).toHaveValue('banner');
    const hidden = [...search.querySelectorAll<HTMLInputElement>('input[type="hidden"]')].map(
      ({ name, value }) => [name, value],
    );
    expect(hidden).toEqual([
      ['status', 'all'],
      ['due', 'none'],
      ['assignee', 'me'],
    ]);
  });
});

describe('the Tasks table’s rows', () => {
  it('links each task by its title, with its number, labels and caption', async () => {
    vi.mocked(listTasks).mockResolvedValue({
      items: [
        TASK,
        {
          ...TASK,
          reference: 'WR-4',
          title: 'Check the links',
          dueOn: null,
          assignees: [
            { userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null },
          ],
        },
      ],
      total: 2,
      page: 1,
      size: 25,
    });

    await renderList();

    expect(screen.getByRole('table', { name: /^Open tasks, sorted by/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Draw the new banner' })).toHaveAttribute(
      'href',
      '/tasks/WR-3',
    );
    expect(screen.getByText('WR-3')).toBeInTheDocument();
    // The status and the priority show in their columns, and under the title on a phone.
    expect(screen.getAllByText('In progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('High').length).toBeGreaterThan(0);
    // An open task whose due date has passed says so; one without a due date says that too.
    expect(screen.getByText('Overdue: Mon, Jan 3, 2000')).toBeInTheDocument();
    expect(screen.getByText('Overdue: due Mon, Jan 3, 2000')).toBeInTheDocument();
    expect(screen.getByText('No due date')).toHaveClass('sr-only');
    // Who each is assigned to, in a column of its own: names for screen readers, or nobody.
    expect(screen.getByRole('columnheader', { name: 'Assigned to' })).toBeInTheDocument();
    expect(screen.getByText('Not assigned')).toHaveClass('sr-only');
    expect(screen.getByText('Assigned to Sam Support')).toHaveClass('sr-only');
  });

  it('says where a search found a task outside its title and number', async () => {
    vi.mocked(listTasks).mockResolvedValue({
      items: [
        {
          ...TASK,
          found: {
            place: 'description',
            author: null,
            excerpt: [{ text: 'banner', match: true }],
          },
        },
      ],
      total: 1,
      page: 1,
      size: 25,
    });

    await renderList({ searchParams: { q: 'banner' } });

    expect(screen.getByText('In the description:', { exact: false })).toBeInTheDocument();
    expect(
      screen.getByRole('table', { name: /^Open tasks matching “banner”/ }),
    ).toBeInTheDocument();
  });
});
