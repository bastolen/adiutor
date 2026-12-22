/**
 * @file Deleting a task for good (decision 0100): with its texts, files,
 * people, checklist, links, history and logged time, at once and without a
 * way back. Its number is never given again, its subtasks stay as tasks of
 * their own, and another task's history that named it only says "another
 * task". The tasks of a project that's being deleted go the same way, a few at a time
 * ({@link eraseNextTasks}).
 */
import { asc, eq, inArray } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { task } from '@/db/schema';
import { formatTaskNumber, taskNumberStartInSearch } from '@/lib/tasks';
import { taskReferenceSchema } from '@/lib/validation';

import { assertMayDeleteForGood } from '../access';
import type { Actor } from '../actor';
import { noteDeletedFiles } from '../attachments';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { forgetProjectCopies } from '../forget-company-copies';
import { changeTask, taskToChange } from './change';

/**
 * Deletes tasks with everything on them, and notes their files for the job
 * that deletes those. Everything else goes with the rows: the foreign keys
 * to a task cascade, or, for a subtask's parent or a task named in another
 * one's history, empty.
 *
 * @param tx - The deletion's transaction, which holds the project's row so that no other change to
 *   its tasks runs.
 * @param ids - The tasks' IDs.
 */
async function eraseTasks(tx: DatabaseTransaction, ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop -- one connection, one query at a time
    await noteDeletedFiles(tx, { taskId: id });
  }
  await tx.delete(task).where(inArray(task.id, [...ids]));
}

/**
 * Deletes the next few tasks of a project that's being deleted, in the
 * transaction in which `lockProjectBeingDeleted` locked it.
 *
 * @param tx - The transaction.
 * @param projectId - The project.
 * @param limit - The most tasks to delete.
 * @returns How many it deleted: 0 once none is left.
 */
export async function eraseNextTasks(
  tx: DatabaseTransaction,
  projectId: string,
  limit: number,
): Promise<number> {
  const rows = await tx
    .select({ id: task.id })
    .from(task)
    .where(eq(task.projectId, projectId))
    .orderBy(asc(task.id))
    .limit(limit)
    .for('update');
  if (rows.length > 0) {
    await eraseTasks(
      tx,
      rows.map(({ id }) => id),
    );
  }
  return rows.length;
}

/**
 * Deletes a task for good, whatever its status and also in an archived
 * project. Nobody is emailed.
 *
 * It takes the project's row more strongly than another change to a task
 * does, so it's the only one to any of the project's tasks while it runs:
 * emptying its subtasks' parent and other tasks' histories can't deadlock
 * with a change to those.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:delete` (staff Admins), and a confirmation with
 *   their second step from the last 15 minutes.
 * @param input - Form input.
 * @param input.task - The task, as its address names it.
 * @param input.confirmNumber - Its number as they typed it to confirm, with or without the key.
 * @returns The key of its project, and its number as it was shown.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found`, `forbidden`,
 *   `invalid` when the number typed isn't the task's (`errors.deletion.wrongTaskNumber`),
 *   `confirmation_required`, `rate_limited` past `RATE_LIMITS.deletionsPerUser`.
 * @throws {ZodError} When no number was typed, or something far too long.
 */
export default async function deleteTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; confirmNumber: string },
): Promise<{ project: string; reference: string }> {
  const access = await taskToChange(ctx, actor, input.task, 'project:delete');
  const { key } = access.project;
  const typed = taskReferenceSchema.parse(input.confirmNumber);
  if (taskNumberStartInSearch(typed, key) !== String(access.task.number)) {
    throw new ServiceError('invalid', 'errors.deletion.wrongTaskNumber');
  }
  await assertMayDeleteForGood(ctx, actor);

  const reference = formatTaskNumber(key, access.task.number);
  await changeTask(
    ctx,
    actor,
    access,
    'project:delete',
    async (tx, { task: locked, project }) => {
      // Before anything is deleted: no copy keeps the task (decision 0103).
      await forgetProjectCopies(tx, project);
      await eraseTasks(tx, [locked.id]);
      await recordEvent(
        ctx,
        {
          action: 'task_deleted',
          actorUserId: actor.id,
          targetUserId: null,
          details: { task: reference },
        },
        tx,
      );
    },
    { projectLock: 'no key update', forgetsCopies: true },
  );
  return { project: key, reference };
}
