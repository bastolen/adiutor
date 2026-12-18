/**
 * @file A project's board (decision 0088, after decision 0037): its tasks in
 * a lane per status, narrowed as its Tasks table narrows them (the search,
 * the priority, the due date, the assignee, the milestone and the labels),
 * each open lane showing its
 * first cards in the table's sort and each closed lane its latest by last
 * activity. Each card says which lanes the reader may move it to (`moves`);
 * every move still goes through `changeTaskStatus`, which checks it again.
 * Everyone who reads the project reads its board.
 *
 * Three queries besides the rows' people and where a search found them,
 * whatever the size: the open lanes, the closed lanes (each picked and
 * counted per status in one windowed query, as the requests' board does)
 * and the cards' rows.
 */
import { and, desc, eq, inArray, lte, type SQL, sql } from 'drizzle-orm';

import { task } from '@/db/schema';
import type { BoardLaneState } from '@/lib/board';
import { resolveTableState } from '@/lib/tables/table-state';
import { PROJECT_TASKS_TABLE } from '@/lib/tables/tables';
import {
  CLOSED_TASK_LANE_LIMIT,
  CLOSED_TASK_STATUSES,
  OPEN_TASK_STATUSES,
  TASK_BOARD_LANES,
  type TaskStatus,
  taskStatusMoves,
} from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { getProjectAccess } from '../projects';
import {
  type ListTasksOptions,
  loadTaskListItems,
  selectTaskListRows,
  type TaskListItem,
  taskListCondition,
  taskOrder,
} from './list';

/** A card on the board: a task as the table lists it, and where the reader may move it. */
export interface TaskBoardCard extends TaskListItem {
  /** The lanes the reader may move it to; none when they may not move it. */
  moves: TaskStatus[];
}

/** A lane of the board: its status, how many tasks it has, and the cards it shows. */
export type TaskBoardLane = BoardLaneState<TaskStatus, TaskBoardCard>;

/** A project's board. */
export interface TaskBoard {
  /** Its lanes, one per status ({@link TASK_BOARD_LANES}). */
  lanes: TaskBoardLane[];
  /** How many cards an open lane shows. */
  size: number;
}

/** What {@link listTaskBoard} is asked for: the table's filters, sort and size, but no status or page. */
export type TaskBoardOptions = Omit<ListTasksOptions, 'status' | 'page'>;

/**
 * Picks the cards of each lane, and counts each lane, in one windowed query.
 *
 * @param ctx - Service context.
 * @param where - The tasks the lanes hold.
 * @param order - The order of the cards within a lane, ending with the task's ID.
 * @param limit - How many cards a lane shows.
 * @returns The picked tasks' IDs, statuses and their status's total, in order within each status.
 */
async function pickCards(
  ctx: ServiceContext,
  where: SQL | undefined,
  order: SQL[],
  limit: number,
): Promise<{ id: string; status: TaskStatus; total: number }[]> {
  const ranked = ctx.db
    .select({
      id: task.id,
      status: task.status,
      rank: sql<number>`row_number() over (partition by ${task.status} order by ${sql.join(order, sql`, `)})`.as(
        'lane_rank',
      ),
      total: sql<string>`count(*) over (partition by ${task.status})`.as('lane_total'),
    })
    .from(task)
    .where(where)
    .as('ranked');
  const rows = await ctx.db
    .select({ id: ranked.id, status: ranked.status, total: ranked.total })
    .from(ranked)
    .where(lte(ranked.rank, limit))
    .orderBy(ranked.status, ranked.rank);
  // Postgres counts in a bigint, which arrives as text.
  return rows.map((row) => ({ ...row, total: Number(row.total) }));
}

/**
 * Loads a project's board for the reader: every lane ({@link TASK_BOARD_LANES})
 * with the project's tasks of its status, narrowed as the Tasks table
 * narrows them. An open lane shows up to `size` cards (the table's page
 * sizes) in the table's sort; Done and Cancelled show their latest
 * {@link CLOSED_TASK_LANE_LIMIT} by last activity, whatever the sort
 * (closing a task is activity).
 *
 * Each card says which lanes the reader may move it to: every other one for
 * whoever works on the project (`taskStatusMoves`), none for everyone else,
 * in an archived project, and while signed in as someone (projects are
 * read-only then).
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param projectKey - The project's key, as its address names it.
 * @param options - The table's filters, its sort and the open lanes' size, and the reader's time
 *   zone.
 * @returns The board.
 * @throws {ServiceError} `not_found` if the project doesn't exist, the reader can't see it or
 *   projects are off.
 */
export async function listTaskBoard(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
  options: TaskBoardOptions,
): Promise<TaskBoard> {
  const { project, permissions } = await getProjectAccess(ctx.db, actor, projectKey);
  const { search = '', priority, due, assignee, milestone, labels, timeZone, ...table } = options;
  const state = resolveTableState(PROJECT_TASKS_TABLE, table);
  const term = search.trim();
  const narrowed = await taskListCondition(ctx, actor, project, {
    search: term,
    priority,
    due,
    assignee,
    milestone,
    labels,
    timeZone,
  });
  const [open, closed] = await Promise.all([
    pickCards(
      ctx,
      and(narrowed, inArray(task.status, [...OPEN_TASK_STATUSES])),
      taskOrder(state),
      state.size,
    ),
    pickCards(
      ctx,
      and(narrowed, inArray(task.status, [...CLOSED_TASK_STATUSES])),
      [desc(task.lastActivityAt), desc(task.id)],
      CLOSED_TASK_LANE_LIMIT,
    ),
  ]);
  const picked = [...open, ...closed];
  const rows =
    picked.length === 0
      ? []
      : await selectTaskListRows(ctx).where(
          and(
            eq(task.projectId, project.id),
            inArray(
              task.id,
              picked.map(({ id }) => id),
            ),
          ),
        );
  const items = await loadTaskListItems(ctx, actor, project, rows, term);
  const mayMove = actor.signedInAs === null;
  return {
    lanes: TASK_BOARD_LANES.map((status): TaskBoardLane => {
      const inLane = picked.filter((card) => card.status === status);
      return {
        status,
        total: inLane[0]?.total ?? 0,
        items: inLane.flatMap(({ id }) => {
          const item = items.get(id);
          // A task whose status changed between the two queries waits for the next load.
          return item?.status === status
            ? [{ ...item, moves: mayMove ? taskStatusMoves(permissions, status) : [] }]
            : [];
        }),
      };
    }),
    size: state.size,
  };
}
