/**
 * @file The rules every board of cards shares (decision 0037): the board of
 * requests and a project's board of tasks. A board has a lane per status,
 * laid out in columns, where two lanes may share one column as its halves
 * (the requests' Closed holds Done above Cancelled), and a card moved to
 * another lane is placed there at once, until the server confirms it. What
 * a status is, which lanes share a column and who may move what are each
 * board's own (`src/lib/requests/board.ts`, `src/lib/tasks/board.ts`).
 * Free of server code, so the boards' client components use it too.
 */

/**
 * The lanes that share a column, a half each, the upper half first, by the
 * column's key ("closed": Done above Cancelled). Every other lane is a
 * column of its own, keyed by its status.
 */
export type BoardGroups<Status extends string> = Readonly<
  Record<string, readonly [Status, Status]>
>;

/** A column of a board, with its lanes: one, or the two halves of a grouped column. */
export interface BoardColumn<Lane> {
  /** The column: its lane's status, or the key of a grouped one ({@link BoardGroups}). */
  key: string;
  /** Its lanes, the upper half first. */
  lanes: Lane[];
}

/** A lane as a board holds it: its status, how many cards it has, and the ones it shows. */
export interface BoardLaneState<Status extends string, Card> {
  /** The lane's status. */
  status: Status;
  /** How many cards have that status, also those the lane doesn't show. */
  total: number;
  /** The cards it shows, in the board's sort. */
  items: Card[];
}

/**
 * The column a lane is in: its own, or the grouped column it's a half of.
 *
 * @param status - The lane's status.
 * @param groups - The board's grouped columns.
 * @returns The column's key.
 */
export function boardColumnOf<Status extends string>(
  status: Status,
  groups: BoardGroups<NoInfer<Status>>,
): string {
  return Object.keys(groups).find((key) => groups[key]?.includes(status) ?? false) ?? status;
}

/**
 * Groups a board's lanes into its columns, in the order of the lanes: a
 * lane in one of `groups` shares its column with the other half, every
 * other lane is a column of its own. The lanes stay what they were (a
 * status each, with its count and cards), so moving a card, its counts and
 * why a drop is refused all work per half.
 *
 * @param lanes - The lanes, in the board's order.
 * @param groups - The board's grouped columns.
 * @returns The columns.
 */
export function boardColumns<Status extends string, Lane extends { status: Status }>(
  lanes: readonly Lane[],
  groups: BoardGroups<NoInfer<Status>>,
): BoardColumn<Lane>[] {
  return lanes.reduce<BoardColumn<Lane>[]>((columns, lane) => {
    const key = boardColumnOf(lane.status, groups);
    const column = columns.find((each) => each.key === key);
    if (column) {
      column.lanes.push(lane);
      return columns;
    }
    return [...columns, { key, lanes: [lane] }];
  }, []);
}

/**
 * Moves a card to another lane until the server confirms it: out of its
 * lane, onto the top of the new one (a move is activity, so under the
 * default sort it's the newest there), with both counts adjusted. A card
 * that isn't on the board, or a move to its own lane, leaves the lanes as
 * they are.
 *
 * @param lanes - The lanes.
 * @param cardId - The card's ID.
 * @param to - The lane it moves to.
 * @returns The lanes after the move.
 */
export function placeMovedCard<Status extends string, Card extends { id: string; status: Status }>(
  lanes: readonly BoardLaneState<Status, Card>[],
  cardId: string,
  to: Status,
): BoardLaneState<Status, Card>[] {
  const card = lanes.flatMap(({ items }) => items).find(({ id }) => id === cardId);
  if (!card || card.status === to) {
    return [...lanes];
  }
  return lanes.map((lane) => {
    if (lane.status === card.status) {
      return {
        ...lane,
        total: Math.max(0, lane.total - 1),
        items: lane.items.filter(({ id }) => id !== cardId),
      };
    }
    if (lane.status === to) {
      return { ...lane, total: lane.total + 1, items: [{ ...card, status: to }, ...lane.items] };
    }
    return lane;
  });
}
