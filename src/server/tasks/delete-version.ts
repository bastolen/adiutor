/**
 * @file Deleting one earlier version of a task's edited text for good
 * (decision 0099), as `deleteRequestTextVersion` does a request's: the
 * version keeps its place, with who edited it and when, and loses its text,
 * since how many versions a text has is what an edit is checked against.
 */
import { and, eq } from 'drizzle-orm';

import { taskTextVersion } from '@/db/schema';
import { formatTaskNumber } from '@/lib/tasks';
import { idSchema } from '@/lib/validation';

import { assertMayDeleteForGood } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { forgetProjectCopies } from '../forget-company-copies';
import { changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';

/**
 * Deletes the text of one earlier version of a task's description or a
 * comment, whatever the task's status and also in an archived project. The
 * text as it is now isn't touched.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:delete` (staff Admins), and a confirmation with
 *   their second step from the last 15 minutes.
 * @param input - Form input.
 * @param input.task - The task, as its address names it.
 * @param input.version - The version's ID.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found` (a version of
 *   another task too), `forbidden`, `confirmation_required`, `rate_limited` past
 *   `RATE_LIMITS.deletionsPerUser`, `conflict` when it was deleted already
 *   (`errors.deletion.versionGone`).
 */
export default async function deleteTaskTextVersion(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; version: string },
): Promise<void> {
  const access = await taskToChange(ctx, actor, input.task, 'project:delete');
  const version = idSchema.safeParse(input.version);
  if (!version.success) {
    throw notFoundError();
  }
  await assertMayDeleteForGood(ctx, actor);

  await changeTask(
    ctx,
    actor,
    access,
    'project:delete',
    async (tx, { task, project }) => {
      const ofTask = and(eq(taskTextVersion.id, version.data), eq(taskTextVersion.taskId, task.id));
      const [found] = await tx
        .select({ deletedAt: taskTextVersion.deletedAt })
        .from(taskTextVersion)
        .where(ofTask);
      if (!found) {
        throw notFoundError();
      }
      if (found.deletedAt !== null) {
        throw new ServiceError('conflict', 'errors.deletion.versionGone');
      }
      // A copy made before the edit has the text as it was (decision 0103).
      await forgetProjectCopies(tx, project);
      await tx
        .update(taskTextVersion)
        .set({ body: '', deletedAt: TASK_CHANGE_MOMENT })
        .where(ofTask);
      await recordEvent(
        ctx,
        {
          action: 'text_version_deleted',
          actorUserId: actor.id,
          targetUserId: null,
          details: { task: formatTaskNumber(project.key, task.number) },
        },
        tx,
      );
    },
    { forgetsCopies: true },
  );
}
