/**
 * @file The rules of a project's board (decision 0088, after decision 0037):
 * a lane per status, in the order a task moves through them, in four columns
 * (To do, In progress, In review, and Closed, whose halves are Done above
 * Cancelled), and cards that move between lanes. Which moves a reader may
 * make comes from the server with each card (`moves`, from
 * `taskStatusMoves`): any status may follow any other for whoever works on
 * the project, so a refused drop only ever means the reader moves no cards.
 * What every board shares is in `src/lib/board.ts`. Free of server code, so
 * the board's client components use them too.
 */
import type { BoardGroups } from '../board';
import { TASK_STATUSES, type TaskStatus } from './values';

/** The board's lanes, one per status, in the order a task moves through them. */
export const TASK_BOARD_LANES: readonly TaskStatus[] = TASK_STATUSES;

/**
 * How many cards a closed lane (the halves of the Closed column) shows: its
 * latest; the Tasks table has the rest.
 */
export const CLOSED_TASK_LANE_LIMIT = 5;

/**
 * The statuses that share a column of the board, a half each, the upper
 * half first: Closed (Done, then Cancelled). Every other status is a column
 * of its own.
 */
export const TASK_GROUPED_LANES = {
  closed: ['done', 'cancelled'],
} as const satisfies BoardGroups<TaskStatus>;

/**
 * Where a project's board is: next to its Tasks table, with the same
 * filters.
 *
 * @param key - The project's key.
 * @returns The board's path, e.g. `/projects/ABC/board`.
 */
export function projectBoardPath(key: string): string {
  return `/projects/${key}/board`;
}

/** Why a card can't go to a lane, for the message a refused drop shows. */
export type TaskMoveRefusal = 'readOnly';

/**
 * Says why a card can't go to a lane, or nothing when it can (or stays where
 * it is). A reader who may move a task may move it to any lane, so the one
 * refusal is `readOnly`: the reader moves no cards (they only follow or
 * read the project, it's archived, or a staff member is signed in as them).
 * The server checks every move again.
 *
 * @param card - The card.
 * @param card.status - The lane it's in.
 * @param card.moves - The lanes the reader may move it to.
 * @param to - The lane it's dropped on.
 * @returns The reason, or `null` when the move is fine or there's nothing to move.
 */
export function taskMoveRefusal(
  card: { status: TaskStatus; moves: readonly TaskStatus[] },
  to: TaskStatus,
): TaskMoveRefusal | null {
  return to === card.status || card.moves.includes(to) ? null : 'readOnly';
}
