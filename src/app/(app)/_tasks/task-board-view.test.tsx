/**
 * @file Tests for a project's board on the server: it asks the service for
 * the page's filters, sort and size (an assignee only when the menu offers
 * it), shows the toggle on Board and the cards per lane instead of the
 * status links, names the lanes, shows what each card says (its number and
 * a subtask's parent, its title as the link to it, its priority and due
 * date, who it's assigned to and where a search found it), and links each
 * lane to the Tasks table of all its tasks, with the board's filters.
 */
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TASK_STATUSES, type TaskStatus } from '@/lib/tasks';
import type { Actor } from '@/server/actor';
import { listProjectLabels, listProjectMilestones } from '@/server/projects';
import { listTaskAssigneeChoices, listTaskBoard, type TaskBoardCard } from '@/server/tasks';

import { testTimeZone } from '../../../../tests/i18n/next-intl-mocks';
import TaskBoardView from './task-board-view';

vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/tasks', () => ({ listTaskBoard: vi.fn(), listTaskAssigneeChoices: vi.fn() }));
vi.mock('@/server/projects', () => ({
  listProjectMilestones: vi.fn(),
  listProjectLabels: vi.fn(),
}));
vi.mock('./board-actions', () => ({ moveTaskAction: vi.fn() }));

/** The reader. */
const worker = { id: 'worker-1', signedInAs: null } as Actor;

/**
 * A card as the service gives it.
 *
 * @param values - What differs from an open task of the project "WEB" that the reader may move.
 * @returns The card.
 */
function card(values: Partial<TaskBoardCard> & { reference: string }): TaskBoardCard {
  return {
    title: 'Draw the new banner',
    status: 'todo',
    priority: 'normal',
    dueOn: null,
    parent: null,
    createdAt: new Date('2026-12-01T09:00:00Z'),
    lastActivityAt: new Date('2026-12-02T09:00:00Z'),
    assignees: [],
    milestone: null,
    labels: [],
    found: null,
    moves: ['in_progress', 'in_review', 'done', 'cancelled'],
    ...values,
  };
}

/**
 * Has the service give these cards, each in its status's lane, and these totals.
 *
 * @param cards - The cards.
 * @param totals - How many tasks a lane has, where it's more than it shows.
 */
function boardOf(cards: TaskBoardCard[], totals: Partial<Record<TaskStatus, number>> = {}) {
  vi.mocked(listTaskBoard).mockResolvedValue({
    size: 25,
    lanes: TASK_STATUSES.map((status) => {
      const items = cards.filter((each) => each.status === status);
      return { status, total: totals[status] ?? items.length, items };
    }),
  });
}

/**
 * Renders the board of the project "WEB", an async server component.
 *
 * @param searchParams - The page's query parameters.
 */
async function renderBoard(searchParams: Record<string, string> = {}) {
  render(await TaskBoardView({ projectKey: 'WEB', actor: worker, searchParams }));
}

/**
 * A lane on the screen.
 *
 * @param name - The start of its heading.
 * @returns The lane's group.
 */
const lane = (name: string) => screen.getByRole('group', { name: new RegExp(`^${name},`) });

beforeEach(() => {
  vi.mocked(listTaskBoard).mockReset();
  vi.mocked(listTaskAssigneeChoices).mockResolvedValue({
    mayBeAssigned: true,
    people: [{ key: 'key-ann', name: 'Ann Support' }],
  });
  vi.mocked(listProjectMilestones).mockReset();
  vi.mocked(listProjectMilestones).mockResolvedValue([
    { id: 'm-1', name: 'Beta', description: '', dueOn: null, closedAt: null },
  ]);
  vi.mocked(listProjectLabels).mockReset();
  vi.mocked(listProjectLabels).mockResolvedValue([
    { key: 'design', name: 'Design', tone: 'blue', archived: false },
  ]);
  boardOf([]);
});

describe('a project’s board, by milestone and label', () => {
  it('asks for the milestone and the labels, and keeps them in its links', async () => {
    await renderBoard({ milestone: 'm-1', labels: 'design' });

    expect(vi.mocked(listTaskBoard).mock.calls.at(-1)?.[3]).toMatchObject({
      milestone: 'm-1',
      labels: ['design'],
    });
    expect(screen.getByRole('button', { name: 'Milestone: Beta' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'List' })).toHaveAttribute(
      'href',
      '/projects/WEB/tasks?milestone=m-1&labels=design',
    );
  });

  it('shows a card’s labels', async () => {
    boardOf([
      card({
        reference: 'WEB-1',
        labels: [{ key: 'design', name: 'Design', tone: 'blue', archived: false }],
      }),
    ]);
    await renderBoard();

    expect(within(lane('To do')).getByText('Design')).toBeInTheDocument();
  });
});

describe('a project’s board', () => {
  it('loads the lanes with the page’s filters, sort and size, in the reader’s time zone', async () => {
    // The setup puts the zone back after each test.
    testTimeZone.current = 'Europe/Amsterdam';
    await renderBoard({
      q: ' banner ',
      status: 'done',
      priority: 'high',
      due: 'week',
      assignee: 'key-ann',
      sort: 'due',
      size: '50',
    });

    expect(listTaskBoard).toHaveBeenCalledWith({ name: 'app context' }, worker, 'WEB', {
      search: 'banner',
      priority: 'high',
      due: 'week',
      assignee: 'key-ann',
      labels: [],
      timeZone: 'Europe/Amsterdam',
      sort: 'due',
      dir: 'asc',
      size: 50,
    });
  });

  it('filters by no assignee the Assignee menu doesn’t offer', async () => {
    await renderBoard({ assignee: 'key-zoe' });

    expect(vi.mocked(listTaskBoard).mock.calls.at(-1)?.[3]).toMatchObject({
      assignee: undefined,
    });
  });

  it('shows the toggle on Board, and the cards per lane instead of status links', async () => {
    await renderBoard({ assignee: 'me' });

    expect(screen.getByRole('link', { name: 'Board' })).toHaveAttribute('aria-current', 'page');
    expect(
      screen.queryByRole('navigation', { name: 'Filter tasks by status' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assignee: Me' })).toBeInTheDocument();
    const sizes = screen.getByRole('group', { name: 'Cards per lane' });
    expect(within(sizes).getByRole('link', { name: '25 cards per lane' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(within(sizes).getByRole('link', { name: '50 cards per lane' })).toHaveAttribute(
      'href',
      '/projects/WEB/board?assignee=me&size=50',
    );
  });

  it('names the lanes, and links a fuller one to the Tasks table with the board’s filters', async () => {
    boardOf([card({ reference: 'WEB-1', status: 'in_review' })], { in_review: 30 });
    await renderBoard({ priority: 'normal' });

    expect(lane('In review')).toHaveAccessibleName(/^In review, 30 tasks/);
    expect(
      within(lane('In review')).getByRole('link', { name: 'See all 30 tasks in In review' }),
    ).toHaveAttribute('href', '/projects/WEB/tasks?status=in_review&priority=normal');
  });

  it('shows what each card says, its title as the link to the task', async () => {
    boardOf([
      card({
        reference: 'WEB-3',
        title: 'Check the footer links',
        priority: 'high',
        dueOn: '2000-01-03',
        assignees: [
          { userId: null, name: 'Sam Support', staff: true, isViewer: false, picture: null },
        ],
        found: {
          place: 'description',
          author: null,
          excerpt: [{ text: 'The footer', match: false }],
        },
      }),
    ]);
    await renderBoard({ q: 'footer' });

    const todo = lane('To do');
    expect(within(todo).getByRole('link', { name: 'Check the footer links' })).toHaveAttribute(
      'href',
      '/tasks/WEB-3',
    );
    expect(within(todo).getByText('WEB-3')).toBeInTheDocument();
    expect(within(todo).getByText('High priority')).toBeInTheDocument();
    expect(within(todo).getByText('Overdue: due Mon, Jan 3, 2000')).toBeInTheDocument();
    expect(within(todo).getByText('Assigned to Sam Support')).toHaveClass('sr-only');
    expect(within(todo).getByRole('button', { name: 'Move WEB-3' })).toBeInTheDocument();
  });

  it('names a subtask’s parent beside its number, linked to it', async () => {
    boardOf([card({ reference: 'WEB-4', parent: 'WEB-1' })]);
    await renderBoard();

    const todo = lane('To do');
    expect(todo).toHaveTextContent('Subtask of WEB-1');
    expect(within(todo).getByRole('link', { name: 'WEB-1' })).toHaveAttribute(
      'href',
      '/tasks/WEB-1',
    );
  });

  it('gives a card the reader can’t move no Move menu', async () => {
    boardOf([card({ reference: 'WEB-1', moves: [] })]);
    await renderBoard();

    expect(screen.queryByRole('button', { name: 'Move WEB-1' })).not.toBeInTheDocument();
  });
});
