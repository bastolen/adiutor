/**
 * @file The queued news about a project's tasks (`task-update`, decision
 * 0091): one job per person and piece of news, queued in the transaction of
 * the change, or of the `task-reminders` job for a due date. Jobs for the
 * same task and person run together, so a comment and the status change
 * that came with it make one email. A payload holds IDs and the kind of news
 * only; the names, the text and whether it's still true are read when it's
 * sent (`readTaskUpdate`).
 */
import { z } from 'zod';

import { defineQueuedKind } from './define';

/**
 * What an email about a task can tell someone: someone else commented
 * (`comment`) or changed its status (`status`), or put them on the task:
 * assigned it to them (`assigned`), mentioned them in one of its texts
 * (`mentioned`) or subscribed them to it (`subscribed`); or its due date is
 * tomorrow (`dueSoon`) or has passed (`overdue`), from the `task-reminders`
 * job.
 */
export const TASK_UPDATE_EVENTS = [
  'comment',
  'status',
  'assigned',
  'mentioned',
  'subscribed',
  'dueSoon',
  'overdue',
] as const;

/** One kind of news about a task. */
export type TaskUpdateEvent = (typeof TASK_UPDATE_EVENTS)[number];

/** The batch group of the emails about tasks; its batch sends them (`src/server/jobs`). */
export const TASK_UPDATES_GROUP = 'task-updates';

/** One piece of news about a task for one person, who gets an email about it. */
const taskNews = z.object({
  /** The task. */
  taskId: z.uuid(),
  /** The person to tell. */
  userId: z.uuid(),
  /** What happened. */
  event: z.enum(TASK_UPDATE_EVENTS),
  /**
   * The entry of the task's history it's about: the comment, the status
   * change, the assignment, or the comment that mentions them. `null` for a
   * mention in the description, for being subscribed and for a reminder.
   */
  entryId: z.uuid().nullable(),
  /**
   * Who did it, where no entry says so: who wrote the mention into the
   * description or subscribed them. `null` otherwise.
   */
  byUserId: z.uuid().nullable(),
  /** The due date a reminder is about (`YYYY-MM-DD`), so a moved one isn't told; `null` otherwise. */
  dueOn: z.iso.date().nullable(),
});

/** A piece of news about a task, as it's queued. */
export type TaskUpdatePayload = z.infer<typeof taskNews>;

/** One piece of news about a task for one person: queue it in the transaction of the change. */
export const taskUpdateJob = defineQueuedKind({
  name: 'task-update',
  payload: taskNews,
  batch: {
    group: TASK_UPDATES_GROUP,
    /**
     * Everything for one person about one task goes into one email.
     *
     * @param payload - A job's payload.
     * @returns The key.
     */
    key: (payload) => `${payload.taskId}:${payload.userId}`,
  },
});
