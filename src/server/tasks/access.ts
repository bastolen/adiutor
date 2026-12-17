/**
 * @file Who reads a task and what they may do with it (decision 0088): whoever
 * reads its project, with what they may do there (`getProjectAccess`). A task
 * someone may not see is "not found" to them, like its project, and so is a
 * number the project never gave. A task is found by its number, as its
 * address names it, or by its ID, for a row that points at it (a file).
 */
import { and, eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { task } from '@/db/schema';
import { parseTaskReference } from '@/lib/tasks';

import type { Actor } from '../actor';
import { notFoundError } from '../errors';
import { getProjectAccess, getProjectAccessById, type ProjectAccess } from '../projects';

/** A task as its row holds it. */
export type TaskRow = typeof task.$inferSelect;

/** A task together with its project and what the actor may do there. */
export interface TaskAccess extends ProjectAccess {
  /** The task. */
  task: TaskRow;
}

/**
 * Loads a task, its project and the actor's permissions there. A task the
 * actor may not see is reported as not found, so its existence isn't
 * revealed, and so is every task while projects are off.
 *
 * @param db - The database.
 * @param actor - The acting user.
 * @param ref - The task, as its address names it (`ABC-12`, any case; unvalidated input is fine).
 * @returns The task, its project and the permissions.
 * @throws {ServiceError} `not_found` if it doesn't exist or isn't visible.
 */
export async function getTaskAccess(
  db: DatabaseOrTransaction,
  actor: Actor,
  ref: string,
): Promise<TaskAccess> {
  const reference = parseTaskReference(ref);
  if (reference === null) {
    throw notFoundError();
  }
  const access = await getProjectAccess(db, actor, reference.key);
  const [found] = await db
    .select()
    .from(task)
    .where(and(eq(task.projectId, access.project.id), eq(task.number, reference.number)));
  if (!found) {
    throw notFoundError();
  }
  return { ...access, task: found };
}

/**
 * Loads a task by its ID, its project and the actor's permissions there, as
 * {@link getTaskAccess} does by its number: for a row that points at the
 * task (a file on one of its texts).
 *
 * @param db - The database.
 * @param actor - The acting user.
 * @param taskId - The task's ID.
 * @returns The task, its project and the permissions.
 * @throws {ServiceError} `not_found` if it doesn't exist or isn't visible.
 */
export async function getTaskAccessById(
  db: DatabaseOrTransaction,
  actor: Actor,
  taskId: string,
): Promise<TaskAccess> {
  const [found] = await db.select().from(task).where(eq(task.id, taskId));
  if (!found) {
    throw notFoundError();
  }
  const access = await getProjectAccessById(db, actor, found.projectId);
  return { ...access, task: found };
}
