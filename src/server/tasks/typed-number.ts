/**
 * @file Reading the number someone typed for another task of a project, for
 * the dialogs that put a task under another as its subtask and link two
 * tasks: "12", "#12" or "WEB-12", in any case. A number after another key is
 * refused as such without looking that key up, so nothing is learnt of
 * other projects.
 */
import { and, eq } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { task } from '@/db/schema';
import { taskNumberInSearch } from '@/lib/tasks';
import { taskReferenceSchema } from '@/lib/validation';

import { ServiceError } from '../errors';

/**
 * Reads the number someone typed for a task of a project.
 *
 * @param typed - What was typed.
 * @param key - The project's key.
 * @param area - Whose messages a refusal takes: the subtasks' or the links'.
 * @returns The task's number in the project.
 * @throws {ServiceError} `invalid` (`errors.tasks.<area>.otherProject`) after another key,
 *   (`errors.tasks.<area>.unknown`) when it's no number.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
export function typedTaskNumber(typed: string, key: string, area: 'subtasks' | 'links'): number {
  const read = taskNumberInSearch(taskReferenceSchema.parse(typed));
  if (read === null) {
    throw new ServiceError('invalid', `errors.tasks.${area}.unknown`);
  }
  if (read.key !== null && read.key !== key) {
    throw new ServiceError('invalid', `errors.tasks.${area}.otherProject`);
  }
  return Number(read.digits);
}

/**
 * Finds a task of a project by its number, without locking it.
 *
 * @param db - The database.
 * @param projectId - The project.
 * @param number - The task's number there.
 * @returns Its ID, or `null` when the project has no such task.
 */
export async function taskIdOf(
  db: DatabaseOrTransaction,
  projectId: string,
  number: number,
): Promise<string | null> {
  const [found] = await db
    .select({ id: task.id })
    .from(task)
    .where(and(eq(task.projectId, projectId), eq(task.number, number)));
  return found?.id ?? null;
}
