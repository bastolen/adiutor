/**
 * @file Tests for the rules of a project's board: its lanes and columns (the
 * Closed column's halves, Done above Cancelled), its path, and the one
 * reason a drop is refused.
 */
import { describe, expect, it } from 'vitest';

import { boardColumns } from '../board';
import { projectBoardPath, TASK_BOARD_LANES, TASK_GROUPED_LANES, taskMoveRefusal } from './board';
import type { TaskStatus } from './values';

describe('the board of a project', () => {
  it('has four columns: To do, In progress, In review, and Closed with Done above Cancelled', () => {
    const lanes = TASK_BOARD_LANES.map((status) => ({ status }));
    expect(
      boardColumns<TaskStatus, { status: TaskStatus }>(lanes, TASK_GROUPED_LANES).map(
        ({ key, lanes: inColumn }) => [key, inColumn.map(({ status }) => status)],
      ),
    ).toEqual([
      ['todo', ['todo']],
      ['in_progress', ['in_progress']],
      ['in_review', ['in_review']],
      ['closed', ['done', 'cancelled']],
    ]);
  });

  it('is next to the project’s Tasks table', () => {
    expect(projectBoardPath('WEB')).toBe('/projects/WEB/board');
  });
});

describe('a refused drop', () => {
  it('refuses nothing that may move, nor a card dropped where it is', () => {
    const card = { status: 'todo' as const, moves: ['in_progress', 'done'] as TaskStatus[] };
    expect(taskMoveRefusal(card, 'in_progress')).toBeNull();
    expect(taskMoveRefusal(card, 'done')).toBeNull();
    expect(taskMoveRefusal({ status: 'todo', moves: [] }, 'todo')).toBeNull();
  });

  it('says the reader only reads otherwise', () => {
    expect(taskMoveRefusal({ status: 'todo', moves: [] }, 'in_review')).toBe('readOnly');
  });
});
