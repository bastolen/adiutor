/**
 * @file Requests linked to tasks (decision 0090), the tasks' side: the
 * `task_request_link` rows, which only this module reads and writes.
 * Linking is the staff's request work and work on the task's project at
 * once, so the module that links them (`src/server/request-tasks/`) checks
 * the request's side through the requests module and hands it over
 * ({@link RequestToLink}); this file checks the task's side, locks the task,
 * then has the request's row locked, and counts the links under those
 * locks. Neither side gets a history entry: the row keeps who linked them
 * and when.
 *
 * What's read of a link here is the task's side: the IDs of a task's
 * requests, for the requests module to keep those the reader may read, and
 * the tasks linked to a request that the reader sees, while projects are on.
 */
import { and, asc, count, eq } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { task, taskRequestLink } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_REQUESTS_PER_TASK, MAX_TASKS_PER_REQUEST } from '@/lib/input-rules';
import { formatTaskNumber, type TaskStatus } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { orderTerms, textOrder } from '../pagination';
import {
  assertMayChange,
  getProjectAccess,
  type ProjectAccess,
  projectsSeenBy,
  projectsWorkedOnBy,
  readProjectsEnabled,
} from '../projects';
import assertNotSignedInAs from '../signed-in-as';
import { getTaskAccess, type TaskAccess } from './access';
import { assertTaskChangeLimit, changeTask, taskToChange } from './change';

/** The request a task is linked to, as the module that links them checked it. */
export interface RequestToLink {
  /** The request's ID. */
  id: string;
  /** Its number with the prefix ("AD-142"), for a refusal to name it. */
  reference: string;
  /**
   * Checks the request's side again inside the change's transaction and
   * locks the request's row (the requests module's `lockRequestToLink`),
   * after the task's row: a change to a request never locks a task.
   */
  lock: (tx: DatabaseTransaction) => Promise<void>;
}

/**
 * Loads the task a request is linked to or unlinked from, and checks the
 * task's side: not signed in as someone, `project:work` in its project, which
 * isn't archived. The change counts against the actor's limit before either
 * is looked up, so a number tried in vain counts too.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The task, as its address names it ("WEB-12").
 * @returns The task, its project and the actor's permissions there.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
export async function taskToLinkRequest(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<TaskAccess> {
  assertNotSignedInAs(actor);
  await assertTaskChangeLimit(ctx, actor);
  return taskToChange(ctx, actor, ref, 'project:work');
}

/**
 * Loads the project a new task is created in, and checks that the actor may
 * create one there: not signed in as someone, `project:work`, not archived.
 * `createTask` checks the same; this lets another module check it first.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param key - The project's key, as its address names it.
 * @returns The project and the actor's permissions there.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while it's archived.
 */
export async function projectForNewTask(
  ctx: ServiceContext,
  actor: Actor,
  key: string,
): Promise<ProjectAccess> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, key);
  assertMayChange(actor, access, 'project:work');
  return access;
}

/**
 * Counts a task's or a request's links, as the change's locks hold them, or
 * as they are when read.
 *
 * @param tx - The change's transaction, or the database.
 * @param side - Which side to count on: the task's column or the request's.
 * @param id - The task or the request.
 * @returns How many links it has.
 */
async function linkCount(
  tx: DatabaseOrTransaction,
  side: typeof taskRequestLink.taskId | typeof taskRequestLink.requestId,
  id: string,
): Promise<number> {
  return firstRow(
    await tx.select({ total: count() }).from(taskRequestLink).where(eq(side, id)),
    'the link count',
  ).total;
}

/**
 * Links a task to a request, with both rows locked: a pair linked already
 * changes nothing, and past `MAX_REQUESTS_PER_TASK` on the task or
 * `MAX_TASKS_PER_REQUEST` on the request it's refused.
 *
 * @param tx - The change's transaction, with the task's and the request's rows locked.
 * @param actor - Who links them.
 * @param taskId - The task.
 * @param linked - The request.
 * @returns Whether it changed.
 * @throws {ServiceError} `invalid` (`errors.tasks.requests.full` or `.requestFull`).
 */
export async function storeRequestLink(
  tx: DatabaseTransaction,
  actor: Actor,
  taskId: string,
  linked: RequestToLink,
): Promise<{ changed: boolean }> {
  const [existing] = await tx
    .select({ id: taskRequestLink.id })
    .from(taskRequestLink)
    .where(and(eq(taskRequestLink.taskId, taskId), eq(taskRequestLink.requestId, linked.id)));
  if (existing) {
    return { changed: false };
  }
  if ((await linkCount(tx, taskRequestLink.taskId, taskId)) >= MAX_REQUESTS_PER_TASK) {
    throw new ServiceError('invalid', 'errors.tasks.requests.full', {
      maximum: MAX_REQUESTS_PER_TASK,
    });
  }
  if ((await linkCount(tx, taskRequestLink.requestId, linked.id)) >= MAX_TASKS_PER_REQUEST) {
    // Without the number: the actor may not see every task the request is linked to.
    throw new ServiceError('invalid', 'errors.tasks.requests.requestFull', {
      request: linked.reference,
    });
  }
  await tx.insert(taskRequestLink).values({ taskId, requestId: linked.id, createdBy: actor.id });
  return { changed: true };
}

/**
 * Links a task to a request whose side the module that links them checked:
 * the task's row first, then the request's, each checked again on its locked
 * rows.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param access - The task, as {@link taskToLinkRequest} loaded it.
 * @param linked - The request.
 * @returns Whether it changed.
 * @throws {ServiceError} What `changeTask` and the request's lock refuse, and `invalid` past a
 *   limit (`errors.tasks.requests.*`).
 */
export async function linkTaskWithRequest(
  ctx: ServiceContext,
  actor: Actor,
  access: TaskAccess,
  linked: RequestToLink,
): Promise<{ changed: boolean }> {
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    await linked.lock(tx);
    return storeRequestLink(tx, actor, locked.task.id, linked);
  });
}

/**
 * Removes the link between a task and a request, with both rows locked as
 * for linking them. A pair that isn't linked (anymore) changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param access - The task, as {@link taskToLinkRequest} loaded it.
 * @param linked - The request.
 * @returns Whether it changed.
 * @throws {ServiceError} What `changeTask` and the request's lock refuse.
 */
export async function unlinkTaskFromRequest(
  ctx: ServiceContext,
  actor: Actor,
  access: TaskAccess,
  linked: RequestToLink,
): Promise<{ changed: boolean }> {
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    await linked.lock(tx);
    const removed = await tx
      .delete(taskRequestLink)
      .where(
        and(eq(taskRequestLink.taskId, locked.task.id), eq(taskRequestLink.requestId, linked.id)),
      )
      .returning({ id: taskRequestLink.id });
    return { changed: removed.length > 0 };
  });
}

/**
 * The requests a task is linked to, by ID, for the requests module to keep
 * those the reader may read, and whether the reader may change the task's
 * links (`project:work` there, not archived, not signed in as someone).
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param ref - The task, as its address names it.
 * @returns The requests' IDs, oldest link first, and whether the reader may change them.
 * @throws {ServiceError} `not_found` when the reader may not see the task.
 */
export async function requestIdsOfTask(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<{ requestIds: string[]; mayChange: boolean }> {
  const access = await getTaskAccess(ctx.db, actor, ref);
  const rows = await ctx.db
    .select({ requestId: taskRequestLink.requestId })
    .from(taskRequestLink)
    .where(eq(taskRequestLink.taskId, access.task.id))
    .orderBy(asc(taskRequestLink.id));
  return {
    requestIds: rows.map(({ requestId }) => requestId),
    mayChange: !actor.signedInAs && access.permissions.has('project:work'),
  };
}

/** A task linked to a request, as a reader of both sees it on the request's page. */
export interface RequestTaskView {
  /** Its number with its project's key, e.g. "WEB-12". */
  reference: string;
  /** Its title. */
  title: string;
  /** Its status. */
  status: TaskStatus;
  /** Its project's name. */
  project: string;
  /**
   * Whether the reader works on its project now (not archived, not signed in
   * as someone), so the task's side lets them remove the link.
   */
  mayChange: boolean;
}

/**
 * Whether a request has as many linked tasks as it may (`MAX_TASKS_PER_REQUEST`),
 * counting every link, also those in projects the reader doesn't see, so its
 * page offers no link that would be refused. It says only that, never how
 * many or where (decision 0090).
 *
 * @param ctx - Service context.
 * @param requestId - The request, which the caller checked the reader may read.
 * @returns Whether no more tasks can be linked to it.
 */
export async function requestHasAllTasks(ctx: ServiceContext, requestId: string): Promise<boolean> {
  return (await linkCount(ctx.db, taskRequestLink.requestId, requestId)) >= MAX_TASKS_PER_REQUEST;
}

/**
 * The tasks linked to a request that the reader sees: those in projects they
 * see (`projectsSeenBy`, archived ones too), none while projects are off.
 *
 * @param ctx - Service context.
 * @param actor - The reader, who may read the request (checked by the caller).
 * @param requestId - The request.
 * @returns The tasks, by project key and then number.
 */
export async function tasksOfRequest(
  ctx: ServiceContext,
  actor: Actor,
  requestId: string,
): Promise<RequestTaskView[]> {
  if (!(await readProjectsEnabled(ctx.db))) {
    return [];
  }
  const seen = projectsSeenBy(ctx.db, actor);
  const workedOn = projectsWorkedOnBy(ctx.db, actor);
  const rows = await ctx.db
    .select({
      key: seen.key,
      project: seen.name,
      number: task.number,
      title: task.title,
      status: task.status,
      workedOnId: workedOn.id,
    })
    .from(taskRequestLink)
    .innerJoin(task, eq(task.id, taskRequestLink.taskId))
    .innerJoin(seen, eq(seen.id, task.projectId))
    .leftJoin(workedOn, eq(workedOn.id, task.projectId))
    .where(eq(taskRequestLink.requestId, requestId))
    .orderBy(asc(seen.key), asc(task.number));
  return rows.map(({ key, number, workedOnId, ...row }) => ({
    ...row,
    reference: formatTaskNumber(key, number),
    mayChange: !actor.signedInAs && workedOnId !== null,
  }));
}

/** A project someone may create a task in, as a choice. */
export interface ProjectForNewTask {
  /** Its key. */
  key: string;
  /** Its name. */
  name: string;
}

/**
 * The projects the actor may create a task in: those they work on now that
 * aren't archived (`projectsWorkedOnBy`), by name; none while projects are
 * off or while signed in as someone.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns The projects.
 */
export async function listProjectsForNewTask(
  ctx: ServiceContext,
  actor: Actor,
): Promise<ProjectForNewTask[]> {
  if (actor.signedInAs || !(await readProjectsEnabled(ctx.db))) {
    return [];
  }
  const workedOn = projectsWorkedOnBy(ctx.db, actor);
  return ctx.db
    .select({ key: workedOn.key, name: workedOn.name })
    .from(workedOn)
    .orderBy(...orderTerms('asc', textOrder(workedOn.name), workedOn.key));
}
