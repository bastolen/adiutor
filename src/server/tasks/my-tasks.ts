/**
 * @file My tasks (decision 0088): the tasks assigned to the reader across
 * their projects, for the My tasks page (`/tasks`), its filter of projects,
 * the dashboard's tile and the navigation's item. The list is narrowed,
 * sorted, paged and searched like a project's Tasks table (`./list.ts`),
 * also by a task's number with its project's key ("WEB-12"), and each task
 * comes with its milestone and labels, as the table has them.
 *
 * An assignment counts only while the reader works on its project now, as
 * the task's page counts its assignees, so one in a project they lost
 * access to, or where they no longer work, is left out whether or not its
 * row was tidied away yet. So is every task of an archived project, where
 * nobody works on anything until it's restored. Which projects count comes
 * from the projects module (`projectsWorkedOnBy`, which the lists join on):
 * this file never reads a project's rows itself. While projects are off
 * there's no list (`not_found`), no tile and no item.
 */
import { and, count, eq, exists, inArray, like, or, type SQL, sql } from 'drizzle-orm';

import { task, taskParticipant } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { searchWords } from '@/lib/search';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { MY_TASKS_TABLE, type TaskSort } from '@/lib/tables/tables';
import {
  formatTaskNumber,
  OPEN_TASK_STATUSES,
  type TaskNumberInSearch,
  taskNumberInSearch,
} from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { orderTerms, paginate, textOrder } from '../pagination';
import {
  assertProjectsOn,
  projectsWorkedOnBy,
  type ProjectsWorkedOn,
  readProjectsEnabled,
  seesProjectWithKey,
  worksOnAnyProject,
} from '../projects';
import { labelsOnTasks } from './labels';
import {
  dueCondition,
  statusesOf,
  type TaskListItem,
  type TaskSearchFound,
  taskOrder,
  textConditions,
  whereFound,
} from './list';
import { milestonesOfTasks } from './milestone';
import { TASK_ASSIGNED } from './participants';
import { parentJoin } from './subtasks';

/** A project as My tasks names it: in its filter, and beside each task. */
export interface MyTaskProject {
  /** Its key, e.g. `WEB`. */
  key: string;
  /** Its name. */
  name: string;
}

/**
 * A task as My tasks shows it: as a project's Tasks table does, with its
 * project, and without who else it's assigned to (the reader is).
 */
export interface MyTaskListItem extends Omit<TaskListItem, 'assignees'> {
  /** Its project. */
  project: MyTaskProject;
}

/** What {@link listMyTasks} is asked for, besides the table's state. */
export interface ListMyTasksOptions extends Partial<TableState<TaskSort>> {
  /** The search, as typed; empty or left out for none. */
  search?: string;
  /**
   * Which statuses: a status filter (`TASK_STATUS_FILTERS`, `open` by
   * default) or one status; anything else is the default.
   */
  status?: string | null;
  /** A due-date filter (`TASK_DUE_FILTERS`), or nothing for every task; anything else is none. */
  due?: string | null;
  /**
   * One project's key, or nothing for every project. A key that names none
   * of the reader's projects matches no task.
   */
  project?: string | null;
  /** The reader's time zone, for what "today" is to the due-date filters. */
  timeZone: string;
}

/**
 * How a task's row joins the reader's assignment to it. Joined with the
 * projects the reader works on now (`projectsWorkedOnBy`), only the
 * assignments that count are left.
 *
 * @param actor - The reader.
 * @returns The condition on `task_participant`.
 */
function assignedTo(actor: Actor): SQL | undefined {
  return and(
    eq(taskParticipant.taskId, task.id),
    TASK_ASSIGNED,
    eq(taskParticipant.userId, actor.id),
  );
}

/**
 * How a task's row joins its project, among the ones the reader works on.
 *
 * @param workedOn - The projects the reader works on now.
 * @returns The condition.
 */
function inProject(workedOn: ProjectsWorkedOn): SQL {
  return eq(workedOn.id, task.projectId);
}

/**
 * The task number a search names, if it names one: digits on their own or
 * after "#" (in any project), or after the key of a project the reader sees.
 * A key that names no such project is a word like any other, as in a
 * project's own search, so "fix 12" still finds what's written.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param term - The search, trimmed and not empty.
 * @returns The number, or `null` when the search names none.
 */
async function numberNamedBy(
  ctx: ServiceContext,
  actor: Actor,
  term: string,
): Promise<TaskNumberInSearch | null> {
  const typed = taskNumberInSearch(term);
  if (typed === null || typed.key === null) {
    return typed;
  }
  return (await seesProjectWithKey(ctx.db, actor, typed.key)) ? typed : null;
}

/**
 * The condition of a number a search names: the task's number starts with
 * its digits, in the project its key names, or in any project without one.
 *
 * @param named - The number.
 * @param workedOn - The projects the task is joined with, whose key it names.
 * @returns The condition.
 */
function numberCondition(named: TaskNumberInSearch, workedOn: ProjectsWorkedOn): SQL | undefined {
  return and(
    named.key === null ? undefined : eq(workedOn.key, named.key),
    // Only digits, so nothing in it means anything to LIKE.
    like(sql`${task.number}::text`, `${named.digits}%`),
  );
}

/**
 * Whether a search named a task by its number.
 *
 * @param named - The number the search names, if any.
 * @param key - The task's project's key.
 * @param number - The task's number.
 * @returns Whether it did.
 */
function namesTask(named: TaskNumberInSearch | null, key: string, number: number): boolean {
  return (
    named !== null &&
    (named.key === null || named.key === key) &&
    String(number).startsWith(named.digits)
  );
}

/** A task as My tasks selects it. */
interface MyTaskRow extends Omit<
  TaskListItem,
  'reference' | 'found' | 'assignees' | 'parent' | 'milestone' | 'labels'
> {
  /** Its ID. */
  id: string;
  /** Its number in the project. */
  number: number;
  /** Its parent's number in the project, when it's a subtask. */
  parentNumber: number | null;
  /** Its project's ID. */
  projectId: string;
  /** The milestone its row names, or `null`. */
  milestoneId: string | null;
  /** Its project's key. */
  projectKey: string;
  /** Its project's name. */
  projectName: string;
}

/**
 * Lists the tasks assigned to the reader for My tasks, across the projects
 * they work on now: narrowed by status (the open ones by default), due date
 * and project, sorted by the table's sort ending with the task's ID, a page
 * at a time, and searched by number (with a project's key or without),
 * title and what's written, each with its milestone and labels. It refuses
 * no one: everyone gets their own.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param options - The table's state, the filters, the search and the reader's time zone.
 * @returns A page of tasks.
 * @throws {ServiceError} `not_found` while projects are off.
 */
export async function listMyTasks(
  ctx: ServiceContext,
  actor: Actor,
  options: ListMyTasksOptions,
): Promise<Paged<MyTaskListItem>> {
  await assertProjectsOn(ctx.db);
  const { search = '', status, due, project: projectKey, timeZone, ...table } = options;
  const state = resolveTableState(MY_TASKS_TABLE, table);
  const term = search.trim();
  const named = term ? await numberNamedBy(ctx, actor, term) : null;
  // A number with "#" or a key names a task rather than words in one; bare digits are both.
  const words = named !== null && !named.bare ? [] : searchWords(term);
  const statuses = statusesOf(status);
  const workedOn = projectsWorkedOnBy(ctx.db, actor);
  const { parent, on: parentOn } = parentJoin();
  const where = and(
    statuses === null ? undefined : inArray(task.status, [...statuses]),
    dueCondition(due, timeZone),
    projectKey ? eq(workedOn.key, projectKey) : undefined,
    term
      ? or(
          ...textConditions(term, words),
          named === null ? undefined : numberCondition(named, workedOn),
        )
      : undefined,
  );
  return paginate(
    state,
    async () =>
      firstRow(
        await ctx.db
          .select({ total: count() })
          .from(task)
          .innerJoin(workedOn, inProject(workedOn))
          .innerJoin(taskParticipant, assignedTo(actor))
          .where(where),
        'the count of my tasks',
      ).total,
    async (limit, offset) => {
      const rows: MyTaskRow[] = await ctx.db
        .select({
          id: task.id,
          number: task.number,
          title: task.title,
          status: task.status,
          priority: task.priority,
          dueOn: task.dueOn,
          parentNumber: parent.number,
          projectId: task.projectId,
          milestoneId: task.milestoneId,
          createdAt: task.createdAt,
          lastActivityAt: task.lastActivityAt,
          projectKey: workedOn.key,
          projectName: workedOn.name,
        })
        .from(task)
        .innerJoin(workedOn, inProject(workedOn))
        .innerJoin(taskParticipant, assignedTo(actor))
        .leftJoin(parent, parentOn)
        .where(where)
        .orderBy(...taskOrder(state))
        .limit(limit)
        .offset(offset);
      const found = term
        ? await whereFound(
            ctx,
            actor,
            rows.map(({ id, title, projectKey: key, number }) => ({
              id,
              title,
              numberMatched: namesTask(named, key, number),
            })),
            term,
            words,
          )
        : new Map<string, TaskSearchFound>();
      const [milestones, labels] = await Promise.all([
        milestonesOfTasks(ctx.db, rows),
        labelsOnTasks(ctx.db, rows),
      ]);
      return rows.map(
        ({
          id,
          number,
          parentNumber,
          projectId,
          milestoneId,
          projectKey: key,
          projectName,
          ...row
        }) => ({
          ...row,
          reference: formatTaskNumber(key, number),
          parent: parentNumber === null ? null : formatTaskNumber(key, parentNumber),
          project: { key, name: projectName },
          milestone: milestones.get(id) ?? null,
          labels: labels.get(id) ?? [],
          found: found.get(id) ?? null,
        }),
      );
    },
  );
}

/**
 * Lists the projects in which tasks are assigned to the reader, in any
 * status, by name: the choices of My tasks' project filter. A project where
 * their assignments no longer count, or that's archived, isn't one.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @returns The projects, by name (then key).
 * @throws {ServiceError} `not_found` while projects are off.
 */
export async function listMyTaskProjects(
  ctx: ServiceContext,
  actor: Actor,
): Promise<MyTaskProject[]> {
  await assertProjectsOn(ctx.db);
  const workedOn = projectsWorkedOnBy(ctx.db, actor);
  const assigned = ctx.db
    .select({ id: task.id })
    .from(task)
    .innerJoin(taskParticipant, assignedTo(actor))
    .where(inProject(workedOn));
  return ctx.db
    .select({ key: workedOn.key, name: workedOn.name })
    .from(workedOn)
    .where(exists(assigned))
    .orderBy(...orderTerms('asc', textOrder(workedOn.name), workedOn.key));
}

/**
 * Whether someone gets My tasks in the navigation and on the dashboard:
 * projects are on, and they work on a project that isn't archived, so a
 * task there may be assigned to them. Someone who only follows or reads
 * projects (a Watcher, Finance, the staff who manage projects without being
 * in one) is never assigned anything, so they don't. It refuses no one; it
 * only answers for the actor themself.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether to show My tasks.
 */
export async function showsMyTasks(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  return (await readProjectsEnabled(ctx.db)) && worksOnAnyProject(ctx.db, actor);
}

/**
 * Counts the open tasks assigned to the reader, for the dashboard's My
 * tasks tile, which shows only for those who get My tasks
 * ({@link showsMyTasks}).
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @returns How many, or `null` when they don't get My tasks.
 */
export async function countMyOpenTasks(ctx: ServiceContext, actor: Actor): Promise<number | null> {
  if (!(await showsMyTasks(ctx, actor))) {
    return null;
  }
  const workedOn = projectsWorkedOnBy(ctx.db, actor);
  return firstRow(
    await ctx.db
      .select({ total: count() })
      .from(task)
      .innerJoin(workedOn, inProject(workedOn))
      .innerJoin(taskParticipant, assignedTo(actor))
      .where(inArray(task.status, [...OPEN_TASK_STATUSES])),
    'the count of my open tasks',
  ).total;
}
