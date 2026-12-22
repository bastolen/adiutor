/**
 * @file How every change to a task is made (decision 0088): checked as the
 * request loaded it ({@link taskToChange}), rate-limited per person, then
 * made in one transaction that checks the actor's rights again on locked
 * rows ({@link changeTask}). Tasks are read-only while a staff member is
 * signed in as someone (`assertMayChange`), and in an archived project.
 *
 * The locks follow "Lock order" in `docs/security-measures.md`: the actor's
 * `user` row (with those of the people a change adds to the task) and
 * `membership` rows `FOR SHARE`, the `project` row `FOR SHARE`
 * (so changes to different tasks of a project don't wait for each other,
 * while each still waits for a change to who's in the project or its
 * archiving, which take it `FOR NO KEY UPDATE`, as deleting a task does:
 * `projectLock`), then the `task` row
 * `FOR NO KEY UPDATE`, with the rows of the other tasks a change writes to
 * (a subtask and its parent), in ID order in one statement.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { task } from '@/db/schema';
import type { ProjectPermission } from '@/lib/authz/projects';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { assertMayChange, lockProjectForChange, type ProjectRow } from '../projects';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { actingUserId } from '../signed-in-as';
import { getTaskAccess, type TaskAccess, type TaskRow } from './access';

/**
 * The moment of a change, for its entries and the task's last activity: the
 * clock once the rows are locked, not when the transaction started, so a
 * change that waited for another comes after it.
 */
export const TASK_CHANGE_MOMENT = sql`clock_timestamp()`;

/**
 * Loads a task to change and checks, as the request loaded it, that the
 * actor may: not signed in as someone else, and with the permission in its
 * project. The change's transaction checks again ({@link changeTask}).
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The task, as its address names it.
 * @param permission - The permission the change needs.
 * @returns The task, its project and the actor's permissions there.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` with
 *   `errors.projects.archived` when only the project's being archived stands in the way.
 */
export async function taskToChange(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
  permission: ProjectPermission,
): Promise<TaskAccess> {
  // First, so a staff member signed in as someone learns nothing of what the person sees.
  assertNotSignedInAs(actor);
  const access = await getTaskAccess(ctx.db, actor, ref);
  assertMayChange(actor, access, permission);
  return access;
}

/**
 * Counts a change to a task (its status, its details, an edit) against the
 * person making it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @throws {ServiceError} `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
export async function assertTaskChangeLimit(
  ctx: Pick<ServiceContext, 'db'>,
  actor: Actor,
): Promise<void> {
  await assertRateLimit(
    ctx,
    `task-change:user:${actingUserId(actor)}`,
    RATE_LIMITS.taskChangesPerUser,
  );
}

/**
 * Counts a comment on a task against the person writing it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @throws {ServiceError} `rate_limited` past `RATE_LIMITS.taskCommentsPerUser`.
 */
export async function assertTaskCommentLimit(
  ctx: Pick<ServiceContext, 'db'>,
  actor: Actor,
): Promise<void> {
  await assertRateLimit(
    ctx,
    `task-comment:user:${actingUserId(actor)}`,
    RATE_LIMITS.taskCommentsPerUser,
  );
}

/** What {@link changeTask} hands the change, as it locked it. */
export interface LockedTask {
  /** The task, as locked. */
  task: TaskRow;
  /**
   * The other tasks it locked (`alsoLockTasks`), those of the same project
   * that are still there; never the task itself.
   */
  others: readonly TaskRow[];
  /** Its project, as locked. */
  project: ProjectRow;
  /** What the actor may do there now, worked out from the locked rows. */
  permissions: ReadonlySet<ProjectPermission>;
}

/**
 * Makes a change to a task in one transaction: checks the actor's rights in
 * its project again on locked rows, as they are now rather than as the
 * request loaded them (a company that lost its access, a staff member taken
 * off the project, an archived project), locks the task, and runs the change.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param access - The task, as {@link taskToChange} loaded it.
 * @param permission - The permission the change needs.
 * @param apply - The change, given the transaction and the locked rows.
 * @param options - Options.
 * @param options.alsoLock - Other users to lock with the actor (`FOR SHARE`, in one statement):
 *   the people a change adds to the task, so a deactivation or a deletion takes turns with it.
 * @param options.alsoLockTasks - Other tasks of the project to lock with it (`FOR NO KEY UPDATE`,
 *   with it, in ID order in one statement): a subtask and its parent, so two changes to one pair
 *   take turns and never deadlock.
 * @param options.projectLock - How the project's row is locked: `share`, or `no key update` for a
 *   change that must be the only one to any of its tasks while it runs (deleting one).
 * @param options.forgetsCopies - Take the lock of the copies of companies' data before the
 *   project's row, for a deletion for good that calls `forgetProjectCopies` (decision 0103).
 * @returns What the change returns.
 * @throws {ServiceError} `forbidden` when the actor lost the permission meanwhile, `invalid`
 *   (`errors.projects.archived`) when the project was archived meanwhile, `not_found` when it or
 *   the task is gone or projects were turned off.
 */
export function changeTask<T>(
  ctx: ServiceContext,
  actor: Actor,
  access: TaskAccess,
  permission: ProjectPermission,
  apply: (tx: DatabaseTransaction, locked: LockedTask) => Promise<T>,
  {
    alsoLock = [],
    alsoLockTasks = [],
    projectLock = 'share',
    forgetsCopies = false,
  }: {
    alsoLock?: readonly string[];
    alsoLockTasks?: readonly string[];
    projectLock?: 'no key update' | 'share';
    forgetsCopies?: boolean;
  } = {},
): Promise<T> {
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, permission, {
      alsoLock,
      throughCompanies: true,
      projectLock,
      forgetsCopies,
    });
    // Postgres locks the rows as the sort hands them over: in ID order.
    const rows = await tx
      .select()
      .from(task)
      .where(
        and(
          inArray(task.id, [access.task.id, ...alsoLockTasks]),
          eq(task.projectId, locked.project.id),
        ),
      )
      .orderBy(asc(task.id))
      .for('no key update');
    const found = rows.find(({ id }) => id === access.task.id);
    if (!found) {
      throw notFoundError();
    }
    return apply(tx, {
      task: found,
      others: rows.filter(({ id }) => id !== found.id),
      project: locked.project,
      permissions: locked.permissions,
    });
  });
}
