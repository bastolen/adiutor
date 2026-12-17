/**
 * @file Commenting on a task (decision 0088): whoever may comment in the
 * project (`project:comment`: a company with Follow or Work access, and the
 * staff on the project) comments on a task in any status, a done one too. A
 * comment moves the task's last activity, and every reader of the task reads
 * it, so a link to one of the staff's pages in it is kept as its text.
 * Commenting subscribes the commenter, also one who unsubscribed before, and
 * the people the comment mentions (`storeTaskMentions`).
 */
import { eq } from 'drizzle-orm';

import { task, taskEntry } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { WRITTEN_TEXT_FORMAT } from '@/lib/requests';
import { taskCommentSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import withoutStaffPageLinks from '../staff-links';
import { assertTaskCommentLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { mentionedInText, storeTaskMentions } from './mentions';
import { subscribeAutomatically } from './participants';

/**
 * Adds a comment to a task, with the people it mentions, and subscribes its
 * author and them to it. The people it mentions are locked with the author.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:comment` in the task's project.
 * @param input - What the comment form sends.
 * @param input.task - The task, as its address names it.
 * @param input.text - The comment, in Markdown.
 * @returns The new comment's ID.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, `rate_limited` past `RATE_LIMITS.taskCommentsPerUser`.
 * @throws {ZodError} When the comment is empty or too long.
 */
export async function commentOnTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; text: string },
): Promise<{ id: string }> {
  const access = await taskToChange(ctx, actor, input.task, 'project:comment');
  const typed = taskCommentSchema.parse(input.text);
  await assertTaskCommentLimit(ctx, actor);
  // Past the limit, as reading the text costs time.
  const written = withoutStaffPageLinks(typed, ctx.baseUrl);
  const mentioned = await mentionedInText(ctx.db, actor.id, access.project.id, written);
  return changeTask(
    ctx,
    actor,
    access,
    'project:comment',
    async (tx, locked) => {
      const stored = firstRow(
        await tx
          .insert(taskEntry)
          .values({
            taskId: locked.task.id,
            kind: 'comment',
            authorId: actor.id,
            body: written,
            bodyFormat: WRITTEN_TEXT_FORMAT,
            createdAt: TASK_CHANGE_MOMENT,
          })
          .returning({ id: taskEntry.id, createdAt: taskEntry.createdAt }),
        'the comment',
      );
      await tx
        .update(task)
        .set({ lastActivityAt: stored.createdAt })
        .where(eq(task.id, locked.task.id));
      await subscribeAutomatically(tx, locked.task.id, [actor.id]);
      // The people the comment mentions, once the comment they belong to is there.
      await storeTaskMentions(
        tx,
        actor,
        { projectId: locked.project.id, taskId: locked.task.id, entryId: stored.id },
        written,
      );
      return { id: stored.id };
    },
    { alsoLock: mentioned },
  );
}
