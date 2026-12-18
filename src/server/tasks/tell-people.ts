/**
 * @file Who is told about what happens to a task (decision 0091): the one
 * place that decides it, as `tellPeopleOnRequest` does for requests
 * (decision 0031). The people on the task are told of a comment and a status
 * change; someone is told when someone else assigns them, subscribes them or
 * mentions them. Never whoever did it. Each piece of news is a `task-update`
 * job per person, queued in the change's transaction, so it's sent only if
 * the change holds; what the email says, and whether it's still true and
 * still theirs, is read when it's sent (`readTaskUpdate`). Title, priority,
 * due date, subtask and checklist changes tell nobody; the due date has its
 * reminders (`./reminders.ts`).
 */
import type { DatabaseTransaction } from '@/db';

import { queueJobs, type TaskUpdatePayload, taskUpdateJob } from '../queue';
import { loadAssignees, loadSubscribers } from './participants';

/** The task a change was made to, and who made it. */
export interface TaskChangeAbout {
  /** The task. */
  task: { id: string; projectId: string };
  /** Who made the change: never told of it. */
  actorId: string;
}

/** A piece of news for everyone on a task: a comment, or a change of its status. */
export interface TaskNews {
  /** What happened. */
  event: 'comment' | 'status';
  /** The entry of the task's history it's about. */
  entryId: string;
}

/**
 * Queues the jobs, one per person and piece of news.
 *
 * @param tx - The change's transaction.
 * @param jobs - The news.
 * @returns How many were queued.
 */
async function queueNews(
  tx: DatabaseTransaction,
  jobs: readonly Omit<TaskUpdatePayload, 'dueOn'>[],
): Promise<number> {
  if (jobs.length === 0) {
    return 0;
  }
  await queueJobs(
    tx,
    taskUpdateJob,
    jobs.map((job) => ({ ...job, dueOn: null })),
  );
  return jobs.length;
}

/**
 * Tells the people on a task of a comment or a status change: its
 * assignees and subscribers as they count now (`loadAssignees`,
 * `loadSubscribers`), never whoever made the change. Someone the comment
 * mentions is told of the mention instead, which says more. Call it once the
 * comment's mentions are stored, so the people they subscribed are told too.
 *
 * @param tx - The change's transaction.
 * @param about - The task and who changed it.
 * @param news - What happened.
 * @param mentioned - The user IDs of the people the comment mentions.
 * @returns How many jobs were queued.
 */
export async function tellPeopleOnTask(
  tx: DatabaseTransaction,
  about: TaskChangeAbout,
  news: readonly TaskNews[],
  mentioned: readonly string[] = [],
): Promise<number> {
  // One after the other: a transaction runs one query at a time.
  const assignees = await loadAssignees(tx, about.task);
  const subscribers = await loadSubscribers(tx, about.task);
  const people = new Set([...assignees, ...subscribers].map(({ id }) => id));
  people.delete(about.actorId);
  const mentions = new Set(mentioned);
  return queueNews(
    tx,
    [...people].flatMap((userId) =>
      news.map(({ event, entryId }) => ({
        taskId: about.task.id,
        userId,
        event: event === 'comment' && mentions.has(userId) ? ('mentioned' as const) : event,
        entryId,
        byUserId: null,
      })),
    ),
  );
}

/**
 * Tells the people someone else assigned to a task. Whoever assigned
 * themself isn't told.
 *
 * @param tx - The change's transaction.
 * @param about - The task and who changed it.
 * @param assigned - The people assigned, each with the `assignees` entry that records it.
 * @returns How many jobs were queued.
 */
export async function tellTaskAssigned(
  tx: DatabaseTransaction,
  about: TaskChangeAbout,
  assigned: readonly { userId: string; entryId: string }[],
): Promise<number> {
  return queueNews(
    tx,
    assigned
      .filter(({ userId }) => userId !== about.actorId)
      .map(({ userId, entryId }) => ({
        taskId: about.task.id,
        userId,
        event: 'assigned' as const,
        entryId,
        byUserId: null,
      })),
  );
}

/**
 * Tells the people someone else subscribed to a task (subscribing leaves no
 * entry, so the job says who did it).
 *
 * @param tx - The change's transaction.
 * @param about - The task and who changed it.
 * @param subscribed - The people subscribed.
 * @returns How many jobs were queued.
 */
export async function tellTaskSubscribed(
  tx: DatabaseTransaction,
  about: TaskChangeAbout,
  subscribed: readonly string[],
): Promise<number> {
  return queueNews(
    tx,
    subscribed
      .filter((userId) => userId !== about.actorId)
      .map((userId) => ({
        taskId: about.task.id,
        userId,
        event: 'subscribed' as const,
        entryId: null,
        byUserId: about.actorId,
      })),
  );
}

/**
 * Tells the people a text newly mentions, where nothing else tells them: a
 * task's description (when it's created or edited) or an edited comment.
 * A comment as it's added is told through {@link tellPeopleOnTask}.
 *
 * @param tx - The change's transaction.
 * @param about - The task and who changed it.
 * @param mentioned - The people the text mentions that it didn't before.
 * @param entryId - The comment, or `null` for the description.
 * @returns How many jobs were queued.
 */
export async function tellTaskMentioned(
  tx: DatabaseTransaction,
  about: TaskChangeAbout,
  mentioned: readonly string[],
  entryId: string | null,
): Promise<number> {
  return queueNews(
    tx,
    [...new Set(mentioned)]
      .filter((userId) => userId !== about.actorId)
      .map((userId) => ({
        taskId: about.task.id,
        userId,
        event: 'mentioned' as const,
        entryId,
        byUserId: entryId === null ? about.actorId : null,
      })),
  );
}
