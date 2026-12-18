/**
 * @file Sends the queued news about tasks (`taskUpdateJob`, decision 0091):
 * one email for everything queued for one person about one task, in their
 * language. What it may show is read when it's sent (`readTaskUpdate`), so
 * someone who is no longer on the task, no longer reads its project or
 * turned emails about tasks off gets nothing, and their jobs are skipped.
 * Its link signs the reader in (`createTaskLink`, decision 0091) and opens
 * the task at the first news that has a place on its page.
 * Every email about a task belongs to the task's thread (`taskThreadId`), so
 * mail apps show them together. Nobody answers one by replying. A mail
 * problem throws, so the batch is tried again later with whatever was
 * queued for it meanwhile.
 */
import { taskUpdateEmail } from '@/emails/task-update';
import { newMessageId, taskThreadId } from '@/lib/email-ids';
import { requestLinkPath } from '@/lib/sign-in/request-link';

import { createTaskLink } from '../../auth/request-links';
import { loadEmailBrand } from '../../branding';
import { TASK_UPDATES_GROUP, taskUpdateJob } from '../../queue';
import recipientLocale from '../../recipient-locale';
import { readTaskUpdate } from '../../tasks';
import { batchedJobRunner, defineJobBatch } from '../define';

/** The kind of the queued news about tasks, for the runner: its batch runs its jobs. */
export const taskUpdateRunner = batchedJobRunner(taskUpdateJob);

/** The batch of the emails about tasks: the jobs of one person and task make one email. */
export const taskUpdatesBatch = defineJobBatch({
  group: TASK_UPDATES_GROUP,
  /**
   * Sends one email for the jobs of one person about one task.
   *
   * @param ctx - Service context.
   * @param jobs - The jobs of one batch key.
   * @returns The jobs that were skipped: all of them when the person gets no email.
   */
  run: async (ctx, jobs) => {
    const news = jobs.flatMap((job) => {
      const payload = taskUpdateJob.read(job);
      return payload ? [{ jobId: job.id, ...payload }] : [];
    });
    const [first] = news;
    const update = first
      ? await readTaskUpdate(
          ctx,
          { taskId: first.taskId, userId: first.userId },
          // One key is one task and one person: news about another would be a mistake.
          news.filter(({ taskId, userId }) => taskId === first.taskId && userId === first.userId),
        )
      : null;
    if (first === undefined || update === null) {
      return { skipped: jobs.map(({ id }) => id) };
    }
    const { reference } = update.task;
    const linkToken = await createTaskLink(ctx.db, { userId: first.userId, taskId: first.taskId });
    const email = await taskUpdateEmail(update.recipient.email, {
      appUrl: ctx.baseUrl,
      brand: await loadEmailBrand(ctx.db),
      locale: await recipientLocale(ctx, update.recipient.locale),
      reference,
      title: update.task.title,
      projectName: update.task.projectName,
      // The reader's own link that signs them in, opening the task at the first news the email
      // tells of: the browser keeps the anchor through the link's redirect, and the comment's
      // place on the page is read when the link is followed.
      url: `${ctx.baseUrl}${requestLinkPath(linkToken, { entry: update.anchor?.entryId ?? null })}${
        update.anchor ? `#${update.anchor.anchor}` : ''
      }`,
      role: update.role,
      items: update.items,
    });
    // Every email about the task is in its thread, so mail apps show them together. It's marked as
    // sent by a machine, so no out-of-office reply answers it as the person.
    await ctx.sendEmail({
      ...email,
      automatic: true,
      messageId: newMessageId(ctx.baseUrl),
      thread: taskThreadId(first.taskId, ctx.baseUrl),
    });
    return { skipped: update.skipped };
  },
});
