/**
 * @file Tests for a project's List | Board toggle: both links keep the
 * search, the filters, the sort and the size, drop the status and the page,
 * and the current view is marked.
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { TaskFilterState } from './task-filters';
import TaskViewToggle from './task-view-toggle';

vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/tasks', () => ({ listTaskAssigneeChoices: vi.fn() }));

/** A Tasks table as it starts: the open tasks, by last activity. */
const START: TaskFilterState = {
  search: '',
  status: 'open',
  priority: undefined,
  due: undefined,
  assignee: undefined,
  requested: { sort: 'activity', dir: 'desc', page: 1, size: 25 },
  choices: { mayBeAssigned: true, people: [] },
};

describe('TaskViewToggle', () => {
  it('links to the table and the board with the filters kept, and marks the view shown', () => {
    const filters: TaskFilterState = {
      ...START,
      search: 'banner',
      status: 'done',
      priority: 'high',
      assignee: 'me',
      requested: { sort: 'due', dir: 'asc', page: 3, size: 50 },
    };

    render(<TaskViewToggle view="list" projectKey="WEB" filters={filters} />);

    const nav = screen.getByRole('navigation', { name: 'View tasks as' });
    expect(within(nav).getByRole('link', { name: 'List' })).toHaveAttribute(
      'href',
      '/projects/WEB/tasks?priority=high&assignee=me&q=banner&sort=due&size=50',
    );
    expect(within(nav).getByRole('link', { name: 'List' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Board' })).toHaveAttribute(
      'href',
      '/projects/WEB/board?priority=high&assignee=me&q=banner&sort=due&size=50',
    );
    expect(within(nav).getByRole('link', { name: 'Board' })).not.toHaveAttribute('aria-current');
  });

  it('links to the views as they start when nothing narrows the tasks down', () => {
    render(<TaskViewToggle view="board" projectKey="WEB" filters={START} />);

    expect(screen.getByRole('link', { name: 'List' })).toHaveAttribute(
      'href',
      '/projects/WEB/tasks',
    );
    expect(screen.getByRole('link', { name: 'Board' })).toHaveAttribute(
      'href',
      '/projects/WEB/board',
    );
    expect(screen.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page');
  });
});
