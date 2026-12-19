/**
 * @file A project's overview (decision 0094, "The overview" in
 * `docs/projects.md`): the numbers its cards show, worked out from the
 * project's tasks whenever it's read and never stored. How many tasks are in
 * each status, the open tasks that are overdue (the earliest due first), how
 * far each milestone is, and the workload: each person's open tasks by
 * status, with how many are overdue, and those assigned to nobody.
 *
 * Every reader of the project (`project:view`) gets the same numbers,
 * since nothing on a task is the staff's alone. A subtask counts as a task of
 * its own. Overdue follows the Tasks table's own rule (`dueCondition`), in
 * the reader's time zone, so a number matches the list it links to; a
 * milestone counts its tasks as a task counts its subtasks
 * (`subtaskProgress`: done, of all but the cancelled ones). The workload
 * lists only the people an open task is assigned to who still work on the
 * project, as the Assignee filter offers them, so it names nobody the tasks
 * don't show already: by their key in the project and their name, never a
 * user ID or an address. Milestones are read through the projects module,
 * and only the ones it returns are counted.
 */
import {
  and,
  asc,
  count,
  countDistinct,
  eq,
  inArray,
  isNotNull,
  ne,
  type SQL,
  sql,
} from 'drizzle-orm';

import { task, taskParticipant, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { visibleName } from '@/lib/display-name';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { PROJECT_WORKLOAD_TABLE, type WorkloadSort } from '@/lib/tables/tables';
import { formatTaskNumber, OPEN_TASK_STATUSES, TASK_STATUSES, type TaskStatus } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { orderTerms, paginate } from '../pagination';
import { loadPictures } from '../people/pictures';
import {
  getProjectAccess,
  milestonesForOverview,
  type MilestoneView,
  type ProjectRow,
  worksOnProjectSql,
} from '../projects';
import { assigneeCondition } from './assignee-filter';
import { type TaskSubtaskView, taskPerson } from './detail';
import { dueCondition } from './list';
import { loadAssigneesOfTasks, TASK_ASSIGNED } from './participants';
import personKey from './person-key';

/** How many overdue tasks the overview shows: the ones overdue longest. */
export const OVERDUE_SHOWN = 5;

/** How many closed milestones the overview shows: the ones closed most recently. */
export const CLOSED_MILESTONES_SHOWN = 10;

/** A milestone on the overview, with how far its tasks are. */
export interface ProjectOverviewMilestone extends MilestoneView {
  /** How many of its tasks are done. */
  done: number;
  /** How many of its tasks count: all but the cancelled ones. */
  total: number;
  /** How many of its tasks are cancelled, which tells a milestone without tasks from one given up. */
  cancelled: number;
}

/** Open tasks counted for the workload: someone's, or those assigned to nobody. */
export interface ProjectWorkloadCounts {
  /** How many are to do. */
  todo: number;
  /** How many are in progress. */
  inProgress: number;
  /** How many are in review. */
  inReview: number;
  /** How many are overdue in the reader's time zone, whatever their status. */
  overdue: number;
  /** How many are open in all: to do, in progress and in review together. */
  open: number;
}

/** One person on the overview's workload, by name, never by ID or address. */
export interface ProjectWorkloadRow extends ProjectWorkloadCounts {
  /**
   * Their key in the project (`personKey`), which the Tasks table's Assignee
   * filter takes for them while they have a name to show.
   */
  key: string;
  /** Their name, or `null` when they have none to show: the page names them as a task's page does. */
  name: string | null;
  /** Whether they're the one reading, whom the Assignee filter's `me` stands for. */
  you: boolean;
}

/** The workload on the overview: each person's open tasks, and those assigned to nobody. */
export interface ProjectWorkload {
  /** A page of the people an open task is assigned to who still work on the project. */
  people: Paged<ProjectWorkloadRow>;
  /** The open tasks assigned to nobody who still works on the project. */
  unassigned: ProjectWorkloadCounts;
}

/** A project's overview, as its Overview tab shows it. */
export interface ProjectOverview {
  /** How many of its tasks are in each status, subtasks among them. */
  statuses: Record<TaskStatus, number>;
  /** How many tasks it has in all. */
  total: number;
  /**
   * Its open tasks that are overdue: how many, and the {@link OVERDUE_SHOWN}
   * overdue longest (the earliest due date first, then by number). `null`
   * when it has no open task.
   */
  overdue: { total: number; tasks: TaskSubtaskView[] } | null;
  /** Its milestones, each with how far its tasks are. */
  milestones: {
    /** The open ones, in the order the project lists them. */
    open: ProjectOverviewMilestone[];
    /** The {@link CLOSED_MILESTONES_SHOWN} closed most recently, the latest first. */
    closed: ProjectOverviewMilestone[];
    /** How many are closed in all. */
    closedTotal: number;
  };
  /** Who its open tasks are assigned to; `null` when it has no open task. */
  workload: ProjectWorkload | null;
}

/** What {@link readProjectOverview} is asked for. */
export interface ProjectOverviewOptions {
  /** The reader's time zone, for what "today" is to the overdue tasks. */
  timeZone: string;
  /** The workload table's state: its sort and page (`PROJECT_WORKLOAD_TABLE`). */
  workload?: Partial<TableState<WorkloadSort>>;
}

/** The open statuses, as the queries name them. */
const OPEN_STATUSES = inArray(task.status, [...OPEN_TASK_STATUSES]);

/**
 * The columns that count open tasks for the workload, over the rows of a
 * query that has the `task` table and only open tasks.
 *
 * @param overdue - The condition that a task is overdue.
 * @returns The columns.
 */
function countColumns(overdue: SQL) {
  /**
   * Counts the rows in a status.
   *
   * @param status - The status.
   * @returns The column.
   */
  const inStatus = (status: TaskStatus) =>
    sql<number>`count(*) filter (where ${eq(task.status, status)})`.mapWith(Number);
  return {
    todo: inStatus('todo'),
    inProgress: inStatus('in_progress'),
    inReview: inStatus('in_review'),
    overdue: sql<number>`count(*) filter (where ${overdue})`.mapWith(Number),
    open: sql<number>`count(*)`.mapWith(Number),
  };
}

/**
 * The ORDER BY terms of the workload: by open tasks or by overdue ones, then
 * by name whichever the direction, or by name alone, each ending with the
 * person's ID.
 *
 * @param state - The table's state.
 * @param counts - The counting columns, which the terms repeat.
 * @returns The terms.
 */
function workloadOrder(
  state: TableState<WorkloadSort>,
  counts: ReturnType<typeof countColumns>,
): SQL[] {
  const name = sql`lower(btrim(${user.name}))`;
  if (state.sort === 'name') {
    return orderTerms(state.dir, name, user.id);
  }
  return [
    ...orderTerms(state.dir, state.sort === 'overdue' ? counts.overdue : counts.open),
    ...orderTerms('asc', name, user.id),
  ];
}

/**
 * Counts a project's tasks in each status, and its overdue ones, in one go.
 *
 * @param ctx - Service context.
 * @param projectId - The project.
 * @param overdue - The condition that a task is overdue.
 * @returns How many are in each status, and how many are overdue.
 */
async function countTasks(
  ctx: ServiceContext,
  projectId: string,
  overdue: SQL,
): Promise<{ statuses: Record<TaskStatus, number>; overdue: number }> {
  const rows = await ctx.db
    .select({
      status: task.status,
      count: count(),
      overdue: sql<number>`count(*) filter (where ${overdue})`.mapWith(Number),
    })
    .from(task)
    .where(eq(task.projectId, projectId))
    .groupBy(task.status);
  const counted = new Map(rows.map((row) => [row.status, row.count]));
  return {
    statuses: Object.fromEntries(
      TASK_STATUSES.map((status) => [status, counted.get(status) ?? 0]),
    ) as Record<TaskStatus, number>,
    overdue: rows.reduce((sum, row) => sum + row.overdue, 0),
  };
}

/**
 * Reads the tasks of a project overdue longest, as a task's page lists its
 * subtasks.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param project - The project.
 * @param overdue - The condition that a task is overdue.
 * @returns The first {@link OVERDUE_SHOWN}.
 */
async function readOverdue(
  ctx: ServiceContext,
  actor: Actor,
  project: ProjectRow,
  overdue: SQL,
): Promise<TaskSubtaskView[]> {
  const rows = await ctx.db
    .select({
      id: task.id,
      number: task.number,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueOn: task.dueOn,
    })
    .from(task)
    .where(and(eq(task.projectId, project.id), overdue))
    .orderBy(asc(task.dueOn), asc(task.number))
    .limit(OVERDUE_SHOWN);
  const assignees = await loadAssigneesOfTasks(
    ctx.db,
    project.id,
    rows.map(({ id }) => id),
  );
  const pictures = await loadPictures(
    ctx.db,
    [...assignees.values()].flatMap((people) => people.map(({ id }) => id)),
  );
  return rows.map(({ id, number, ...row }) => ({
    ...row,
    reference: formatTaskNumber(project.key, number),
    assignees: (assignees.get(id) ?? []).map((person) => taskPerson(person, actor, pictures)),
  }));
}

/**
 * Reads a project's milestones through the projects module, each with how
 * far its tasks are: only the milestones it returns are counted, whatever a
 * task's row names.
 *
 * @param ctx - Service context.
 * @param projectId - The project.
 * @returns The milestones.
 */
async function readMilestones(
  ctx: ServiceContext,
  projectId: string,
): Promise<ProjectOverview['milestones']> {
  const [milestones, rows] = await Promise.all([
    milestonesForOverview(ctx.db, projectId, CLOSED_MILESTONES_SHOWN),
    ctx.db
      .select({
        milestoneId: task.milestoneId,
        // As `subtaskProgress` counts: done, of all but the cancelled ones.
        done: sql<number>`count(*) filter (where ${eq(task.status, 'done')})`.mapWith(Number),
        total: sql<number>`count(*) filter (where ${ne(task.status, 'cancelled')})`.mapWith(Number),
        cancelled: sql<number>`count(*) filter (where ${eq(task.status, 'cancelled')})`.mapWith(
          Number,
        ),
      })
      .from(task)
      .where(and(eq(task.projectId, projectId), isNotNull(task.milestoneId)))
      .groupBy(task.milestoneId),
  ]);
  const counted = new Map(rows.map(({ milestoneId, ...progress }) => [milestoneId, progress]));
  /**
   * A milestone with how far its tasks are.
   *
   * @param milestone - The milestone.
   * @returns It, counted.
   */
  const withProgress = (milestone: MilestoneView): ProjectOverviewMilestone => ({
    ...milestone,
    ...(counted.get(milestone.id) ?? { done: 0, total: 0, cancelled: 0 }),
  });
  return {
    open: milestones.open.map(withProgress),
    closed: milestones.closed.map(withProgress),
    closedTotal: milestones.closedTotal,
  };
}

/**
 * Reads the workload: a page of the people an open task of the project is
 * assigned to who still work on it (`worksOnProjectSql`, as the Assignee
 * filter has them), each with their open tasks counted (a task with several
 * assignees counts for each), and the open tasks assigned to nobody who
 * still works on it (the Assignee filter's `none`).
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param projectId - The project.
 * @param overdue - The condition that a task is overdue.
 * @param table - The table's state, as asked for.
 * @returns The workload.
 */
async function readWorkload(
  ctx: ServiceContext,
  actor: Actor,
  projectId: string,
  overdue: SQL,
  table: Partial<TableState<WorkloadSort>>,
): Promise<ProjectWorkload> {
  const state = resolveTableState(PROJECT_WORKLOAD_TABLE, table);
  const counts = countColumns(overdue);
  const assigned = and(
    eq(task.projectId, projectId),
    OPEN_STATUSES,
    TASK_ASSIGNED,
    worksOnProjectSql(user, projectId),
  );
  const nobody = await assigneeCondition(ctx.db, actor, projectId, 'none');
  const [people, unassigned] = await Promise.all([
    paginate(
      state,
      async () =>
        firstRow(
          await ctx.db
            .select({ total: countDistinct(user.id) })
            .from(taskParticipant)
            .innerJoin(task, eq(task.id, taskParticipant.taskId))
            .innerJoin(user, eq(user.id, taskParticipant.userId))
            .where(assigned),
          'the workload count',
        ).total,
      async (limit, offset) => {
        const rows = await ctx.db
          .select({ id: user.id, name: user.name, ...counts })
          .from(taskParticipant)
          .innerJoin(task, eq(task.id, taskParticipant.taskId))
          .innerJoin(user, eq(user.id, taskParticipant.userId))
          .where(assigned)
          .groupBy(user.id)
          .orderBy(...workloadOrder(state, counts))
          .limit(limit)
          .offset(offset);
        return rows.map(({ id, name, ...row }) => ({
          ...row,
          key: personKey(projectId, id),
          name: visibleName(name),
          you: id === actor.id,
        }));
      },
    ),
    ctx.db
      .select(counts)
      .from(task)
      .where(and(eq(task.projectId, projectId), OPEN_STATUSES, nobody)),
  ]);
  return { people, unassigned: firstRow(unassigned, 'the unassigned count') };
}

/**
 * Reads a project's overview for its Overview tab: the same for everyone
 * who reads the project, an archived one too. Its queries run on the pool
 * in two rounds, the second (the overdue tasks and the workload) only for a
 * project with an open task, so one read never takes every connection.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs to see the project (`project:view`).
 * @param projectKey - The project's key, as its address names it.
 * @param options - The reader's time zone and the workload table's state.
 * @returns The overview.
 * @throws {ServiceError} `not_found` if the project doesn't exist, the reader can't see it or
 *   projects are off.
 */
export async function readProjectOverview(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
  options: ProjectOverviewOptions,
): Promise<ProjectOverview> {
  const { project } = await getProjectAccess(ctx.db, actor, projectKey);
  // The Tasks table's own rule, so the numbers match the list they link to.
  const overdue = dueCondition('overdue', options.timeZone) ?? sql`false`;
  const [counted, milestones] = await Promise.all([
    countTasks(ctx, project.id, overdue),
    readMilestones(ctx, project.id),
  ]);
  const { statuses } = counted;
  const total = TASK_STATUSES.reduce((sum, status) => sum + statuses[status], 0);
  if (OPEN_TASK_STATUSES.every((status) => statuses[status] === 0)) {
    return { statuses, total, overdue: null, milestones, workload: null };
  }
  const [tasks, workload] = await Promise.all([
    readOverdue(ctx, actor, project, overdue),
    readWorkload(ctx, actor, project.id, overdue, options.workload ?? {}),
  ]);
  return { statuses, total, overdue: { total: counted.overdue, tasks }, milestones, workload };
}
