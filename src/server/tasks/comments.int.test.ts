/**
 * @file Integration tests for commenting on a task (decision 0088): whoever
 * may comment in the project comments, in any status, a done one too; the
 * comment moves the task's last activity, keeps links to the staff's pages
 * as their text, subscribes the commenter, and counts against its own rate
 * limit.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { task, taskEntry, taskParticipant } from '@/db/schema';

import { fillRateLimitBucket, storeTask } from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { RATE_LIMITS } from '../rate-limit';
import { commentOnTask } from './comments';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id, { status: 'done' })).id;
  ref = `${world.key}-1`;
});

/**
 * How commenting ends for someone.
 *
 * @param actor - Who comments.
 * @returns `done`, or the service error's code and message.
 */
async function tryComment(actor: Actor): Promise<string> {
  try {
    await commentOnTask(ctx, actor, { task: ref, text: 'Looks good.' });
    return 'done';
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

describe('commentOnTask', () => {
  it('stores the comment on a done task and moves its last activity to it', async () => {
    const { id } = await commentOnTask(ctx, world.follower, {
      task: ref,
      text: `Thanks! See [the user](${ctx.baseUrl}/admin/users/1).`,
    });
    const [comment] = await db.select().from(taskEntry).where(eq(taskEntry.id, id));
    expect(comment).toMatchObject({
      kind: 'comment',
      authorId: world.follower.id,
      body: 'Thanks! See the user.',
      bodyFormat: 'markdown',
      editedAt: null,
      fromValue: null,
      toValue: null,
    });
    const [after] = await db.select().from(task).where(eq(task.id, taskId));
    expect(after?.lastActivityAt).toEqual(comment?.createdAt);
    expect(after?.status).toBe('done');
  });

  it('subscribes the commenter, also after they unsubscribed', async () => {
    /**
     * Who's subscribed to the task.
     *
     * @returns Their user IDs, sorted.
     */
    const subscribers = async () =>
      (
        await db
          .select({ userId: taskParticipant.userId })
          .from(taskParticipant)
          .where(and(eq(taskParticipant.taskId, taskId), eq(taskParticipant.role, 'subscriber')))
      )
        .map(({ userId }) => userId)
        .sort();
    await commentOnTask(ctx, world.follower, { task: ref, text: 'Which colours?' });
    await commentOnTask(ctx, world.finance, { task: ref, text: 'Noted.' });
    expect(await subscribers()).toEqual([world.follower.id, world.finance.id].sort());

    await db
      .delete(taskParticipant)
      .where(and(eq(taskParticipant.taskId, taskId), eq(taskParticipant.userId, world.finance.id)));
    await commentOnTask(ctx, world.finance, { task: ref, text: 'Back again.' });
    expect(await subscribers()).toEqual([world.follower.id, world.finance.id].sort());
  });

  it('lets whoever may comment in the project comment, and nobody else', async () => {
    expect(await tryComment(world.worker)).toBe('done');
    expect(await tryComment(world.follower)).toBe('done');
    expect(await tryComment(world.staff)).toBe('done');
    expect(await tryComment(world.finance)).toBe('done');
    expect(await tryComment(world.watcher)).toBe('forbidden: errors.forbidden');
    expect(await tryComment(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await tryComment(world.otherStaff)).toBe('not_found: errors.notFound');
    expect(await tryComment(world.outsider)).toBe('not_found: errors.notFound');
  });

  it('refuses an empty comment, an archived project and too many comments', async () => {
    await expect(
      commentOnTask(ctx, world.worker, { task: ref, text: '  ' }),
    ).rejects.toBeInstanceOf(ZodError);
    await fillRateLimitBucket(
      db,
      `task-comment:user:${world.worker.id}`,
      RATE_LIMITS.taskCommentsPerUser.limit,
    );
    expect(await tryComment(world.worker)).toBe('rate_limited: errors.tooManyAttempts');
    const archived = await storeTaskProject({ archived: true });
    await storeTask(db, archived.project.id);
    expect(
      await commentOnTask(ctx, archived.follower, { task: `${archived.key}-1`, text: 'Hi' }).then(
        () => 'done',
        (error: unknown) => (error instanceof ServiceError ? error.key : error),
      ),
    ).toBe('errors.projects.archived');
  });
});
