/**
 * @file Tests for the browser part of a project's board: its four columns
 * (Closed with Done above Cancelled), the lanes with their counts, "See
 * all" and an empty lane in the tasks' words, the Move menu offering every
 * other lane and none on a card the reader can't move, a move made at once
 * (no question before Done) and saved by the task's reference from the
 * lane it was in, and a refused drop saying the reader only reads. What the
 * shared board does besides is tested with the requests' board.
 */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BoardDragEvents } from '@/components/ui/board/board-drag';
import { Toaster } from '@/components/ui/toast';
import type { ActionResult } from '@/lib/action-result';
import type { BoardLaneState } from '@/lib/board';
import { defined } from '@/lib/defined';
import { TASK_STATUSES, type TaskStatus } from '@/lib/tasks';

import stubLayout from '../../../../tests/ui/layout';
import toastRegion from '../../../../tests/ui/toast-region';
import { moveTaskAction } from './board-actions';
import TaskBoard, { type TaskBoardCardView } from './task-board';

vi.mock('./board-actions', () => ({ moveTaskAction: vi.fn() }));

/** A stand-in for the drag and drop: it hands the test what the board hears of a drag. */
const dragKit = vi.hoisted(() => {
  const given = { events: null as BoardDragEvents | null };
  return {
    given,
    kit: {
      card: vi.fn(() => () => {}),
      lane: vi.fn(() => () => {}),
      watch: vi.fn(({ events }: { events: BoardDragEvents }) => {
        given.events = events;
        return () => {
          given.events = null;
        };
      }),
    },
  };
});

vi.mock('@/components/ui/board/board-drag', () => ({ default: dragKit.kit }));

/** Each lane's name. */
const NAMES: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  in_review: 'In review',
  done: 'Done',
  cancelled: 'Cancelled',
};

/** Each lane's link to the Tasks table. */
const SEE_ALL = Object.fromEntries(
  TASK_STATUSES.map((status) => [status, `/projects/WEB/tasks?status=${status}`]),
) as Record<TaskStatus, string>;

/**
 * A card, with its title as its content.
 *
 * @param number - The task's number.
 * @param status - Its lane.
 * @param movable - Whether the reader may move it: to every other lane.
 * @returns The card.
 */
function card(number: number, status: TaskStatus, movable: boolean): TaskBoardCardView {
  return {
    id: `WEB-${number}`,
    reference: `WEB-${number}`,
    status,
    moves: movable ? TASK_STATUSES.filter((to) => to !== status) : [],
    body: <span>{`Task ${number}`}</span>,
    meta: null,
  };
}

/**
 * The board's lanes: two cards in To do (of three tasks), one in Done of
 * seven, and the others empty.
 *
 * @param movable - Whether the reader may move the cards.
 * @returns The lanes.
 */
function lanes(movable = true): BoardLaneState<TaskStatus, TaskBoardCardView>[] {
  const cards: Partial<Record<TaskStatus, { total: number; items: TaskBoardCardView[] }>> = {
    todo: { total: 3, items: [card(1, 'todo', movable), card(2, 'todo', movable)] },
    done: { total: 7, items: [card(3, 'done', movable)] },
  };
  return TASK_STATUSES.map((status) => ({
    status,
    total: cards[status]?.total ?? 0,
    items: cards[status]?.items ?? [],
  }));
}

/**
 * A lane on the screen.
 *
 * @param name - The start of its heading.
 * @returns The lane's group.
 */
const lane = (name: string) => screen.getByRole('group', { name: new RegExp(`^${name},`) });

/**
 * Shows the board, with a place for toasts.
 *
 * @param movable - Whether the reader may move the cards.
 */
function renderBoard(movable = true) {
  render(
    <>
      <Toaster />
      <TaskBoard lanes={lanes(movable)} names={NAMES} seeAll={SEE_ALL} />
    </>,
  );
}

beforeEach(() => {
  stubLayout();
});

afterEach(() => {
  vi.mocked(moveTaskAction).mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TaskBoard', () => {
  it('has four columns, Closed holding Done above Cancelled, each lane named with its count', () => {
    renderBoard();

    expect(document.querySelectorAll('[data-column]')).toHaveLength(4);
    expect(lane('To do')).toHaveAccessibleName(/^To do, 3 tasks/);
    expect(within(lane('In review')).getByText('No tasks')).toBeInTheDocument();
    expect(
      within(lane('To do')).getByRole('link', { name: 'See all 3 tasks in To do' }),
    ).toHaveAttribute('href', '/projects/WEB/tasks?status=todo');

    const closed = screen.getByRole('group', { name: /^Closed, 7 tasks/ });
    const done = within(closed).getByRole('group', { name: 'Done, 7 tasks' });
    const cancelled = within(closed).getByRole('group', { name: 'Cancelled, 0 tasks' });
    expect(done.compareDocumentPosition(cancelled)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // A closed lane shows its latest cards, and says so.
    expect(within(done).getByRole('list')).toHaveAccessibleName('Latest 1 of 7');
  });

  it('offers every other lane, and no menu on a card the reader can’t move', async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(screen.getByRole('button', { name: 'Move WEB-1' }));
    expect(
      within(screen.getByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['In progress', 'In review', 'Done', 'Cancelled']);
  });

  it('shows no Move menu to someone who only reads the project', () => {
    renderBoard(false);

    expect(screen.queryByRole('button', { name: /^Move/ })).not.toBeInTheDocument();
  });

  it('moves a card to Done at once, saved by its reference from the lane it was in', async () => {
    /** Answers the move, once the test has looked at the board while it's under way. */
    let answer: (result: ActionResult) => void = () => {};
    vi.mocked(moveTaskAction).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    const user = userEvent.setup();
    renderBoard();

    await user.click(screen.getByRole('button', { name: 'Move WEB-2' }));
    await user.click(screen.getByRole('menuitem', { name: 'Done' }));

    // No question first: a task's status changes on pick on its page too.
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(moveTaskAction).toHaveBeenCalledWith({ task: 'WEB-2', status: 'done', from: 'todo' });
    // In its new lane straight away, and focus followed it there.
    const moved = within(lane('Done')).getByRole('button', { name: 'Move WEB-2' });
    expect(moved).toHaveFocus();

    await act(async () => {
      answer({ ok: true, message: 'WEB-2 moved to Done.' });
    });
    await waitFor(() => expect(toastRegion()).toHaveTextContent('WEB-2 moved to Done.'));
  });

  it('says a card dropped by someone who only reads stays where it is', async () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: true,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    renderBoard(false);
    await waitFor(() => expect(dragKit.given.events).not.toBeNull());
    const events = defined(dragKit.given.events, 'the drag events');
    const dragged = { id: 'WEB-1', status: 'todo' as const, moves: [] };

    act(() => events.onStart(dragged));
    act(() => events.onDrop(dragged, { accepted: null, under: 'in_review' }));

    expect(moveTaskAction).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'WEB-1 stays where it is: you can only read it.',
    );
  });
});
