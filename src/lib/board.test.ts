/**
 * @file Tests for the rules every board shares: its columns, where two lanes
 * may share one as its halves, and placing a moved card until the server
 * confirms it.
 */
import { describe, expect, it } from 'vitest';

import { boardColumnOf, boardColumns, type BoardLaneState, placeMovedCard } from './board';

/** A board's lanes, in order, with Done and Cancelled sharing a column. */
const STATUSES = ['todo', 'doing', 'done', 'cancelled'] as const;

/** A lane of that board. */
type Lane = (typeof STATUSES)[number];

/** The column Done and Cancelled share. */
const GROUPS = { closed: ['done', 'cancelled'] } as const;

describe('a board’s columns', () => {
  it('group the halves into one column and give every other lane its own', () => {
    const columns = boardColumns(
      STATUSES.map((status) => ({ status, total: 0 })),
      GROUPS,
    );

    expect(columns.map(({ key, lanes }) => [key, lanes.map(({ status }) => status)])).toEqual([
      ['todo', ['todo']],
      ['doing', ['doing']],
      ['closed', ['done', 'cancelled']],
    ]);
  });

  it('keep each lane as it was, so counts and moves stay per half', () => {
    const done = { status: 'done' as const, total: 7 };
    const cancelled = { status: 'cancelled' as const, total: 2 };

    expect(boardColumns([done, cancelled], GROUPS)).toEqual([
      { key: 'closed', lanes: [done, cancelled] },
    ]);
  });

  it('say which column a lane is in', () => {
    expect(boardColumnOf<Lane>('doing', GROUPS)).toBe('doing');
    expect(boardColumnOf<Lane>('cancelled', GROUPS)).toBe('closed');
    expect(boardColumnOf<Lane>('done', {})).toBe('done');
  });
});

describe('placing a moved card', () => {
  /** A lane of these three. */
  type Status = 'todo' | 'doing' | 'done';
  /** Three lanes with two cards in Doing. */
  const lanes: BoardLaneState<Status, { id: string; status: Status }>[] = [
    { status: 'todo', total: 4, items: [] },
    {
      status: 'doing',
      total: 2,
      items: [
        { id: 'a', status: 'doing' },
        { id: 'b', status: 'doing' },
      ],
    },
    { status: 'done', total: 30, items: [{ id: 'c', status: 'done' }] },
  ];

  it('takes it out of its lane and puts it on top of the new one, with both counts', () => {
    expect(placeMovedCard(lanes, 'b', 'done')).toEqual([
      { status: 'todo', total: 4, items: [] },
      { status: 'doing', total: 1, items: [{ id: 'a', status: 'doing' }] },
      {
        status: 'done',
        total: 31,
        items: [
          { id: 'b', status: 'done' },
          { id: 'c', status: 'done' },
        ],
      },
    ]);
  });

  it('leaves the lanes as they are for a card that isn’t there, or a move to its own lane', () => {
    expect(placeMovedCard(lanes, 'missing', 'done')).toEqual(lanes);
    expect(placeMovedCard(lanes, 'a', 'doing')).toEqual(lanes);
  });
});
