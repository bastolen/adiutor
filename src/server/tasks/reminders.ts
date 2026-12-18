/**
 * @file The reminders of tasks' due dates (decision 0091), for the hourly
 * `task-reminders` job: the people on an open task (its assignees and
 * subscribers, as they count now) who read its project are reminded the day
 * before its due date and once it passed, from 8:00 in their own time zone
 * (`taskReminderFor`). Each reminder is noted in `task_reminder` once per
 * person, kind and due date, in the transaction that queues its email, so a
 * run that's tried again reminds nobody twice and a due date that moves
 * reminds again. It's noted also while the person turned emails about tasks
 * off, so turning them on never sends old reminders.
 */
import { and, asc, between, inArray } from 'drizzle-orm';

import { task, taskReminder, user } from '@/db/schema';
import { todayIn } from '@/lib/calendar';
import {
  hourIn,
  OPEN_TASK_STATUSES,
  shiftDay,
  TASK_REMINDER_WINDOW_DAYS,
  taskReminderFor,
  type TaskReminderKind,
} from '@/lib/tasks';

import type { ServiceContext } from '../context';
import { readProjectsEnabled } from '../projects';
import { queueJobs, taskUpdateJob } from '../queue';
import recipientTimeZone from '../recipient-time-zone';
import { loadAssignees, loadSubscribers } from './participants';
import { projectReadBy } from './read-task-update';

/** The most tasks one run looks at; the next run goes on with what's left. */
export const MAX_REMINDED_TASKS = 500;

/** The news each kind of reminder is told as. */
const NEWS_OF_REMINDER = { due_soon: 'dueSoon', overdue: 'overdue' } as const satisfies Record<
  TaskReminderKind,
  string
>;

/** A task with a due date the job looks at. */
interface DueTask {
  id: string;
  projectId: string;
  dueOn: string;
}

/**
 * The reminders the people on a task get now: each person who reads its
 * project, once their own day and hour call for one.
 *
 * @param ctx - Service context.
 * @param found - The task.
 * @param now - The moment of the run.
 * @returns Whom to remind of what.
 */
async function remindersOf(
  ctx: Pick<ServiceContext, 'db'>,
  found: DueTask,
  now: Date,
): Promise<{ userId: string; kind: TaskReminderKind }[]> {
  const people = new Set(
    [...(await loadAssignees(ctx.db, found)), ...(await loadSubscribers(ctx.db, found))].map(
      ({ id }) => id,
    ),
  );
  if (people.size === 0) {
    return [];
  }
  const zones = await ctx.db
    .select({ id: user.id, timeZone: user.timeZone })
    .from(user)
    .where(inArray(user.id, [...people]));
  const reminders: { userId: string; kind: TaskReminderKind }[] = [];
  for (const { id, timeZone } of zones) {
    // eslint-disable-next-line no-await-in-loop -- a handful of people, each in their own zone
    const zone = await recipientTimeZone(ctx, timeZone);
    const kind = taskReminderFor({
      dueOn: found.dueOn,
      today: todayIn(zone, now),
      hour: hourIn(zone, now),
    });
    // Only someone who reads the project now, and never about an archived one.
    // eslint-disable-next-line no-await-in-loop -- only for those a reminder is due for
    if (kind !== null && (await projectReadBy(ctx, id, found.projectId)) !== null) {
      reminders.push({ userId: id, kind });
    }
  }
  return reminders;
}

/**
 * Reminds the people on open tasks of their due dates, for the hourly job:
 * notes each reminder that's due and wasn't noted yet, and queues its email
 * in the same transaction. Nothing while projects are off. Stops starting
 * new tasks at the deadline, and looks at no more than
 * {@link MAX_REMINDED_TASKS}, the soonest due first.
 *
 * @param ctx - Service context.
 * @param deadline - When to stop starting new work.
 * @param now - The moment of the run.
 * @returns How many tasks it looked at and how many emails it queued.
 */
export async function checkTaskReminders(
  ctx: Pick<ServiceContext, 'db'>,
  deadline: Date,
  now: Date = new Date(),
): Promise<{ tasks: number; notices: number }> {
  if (!(await readProjectsEnabled(ctx.db))) {
    return { tasks: 0, notices: 0 };
  }
  // Every time zone's today is within a day of UTC's.
  const today = todayIn('UTC', now);
  const due = await ctx.db
    .select({ id: task.id, projectId: task.projectId, dueOn: task.dueOn })
    .from(task)
    .where(
      and(
        inArray(task.status, [...OPEN_TASK_STATUSES]),
        between(
          task.dueOn,
          shiftDay(today, -TASK_REMINDER_WINDOW_DAYS),
          shiftDay(today, TASK_REMINDER_WINDOW_DAYS),
        ),
      ),
    )
    .orderBy(asc(task.dueOn), asc(task.id))
    .limit(MAX_REMINDED_TASKS);
  let tasks = 0;
  let notices = 0;
  for (const { id, projectId, dueOn } of due) {
    if (Date.now() >= deadline.getTime() || dueOn === null) {
      break;
    }
    // eslint-disable-next-line no-await-in-loop -- one task at a time, until the deadline
    const reminders = await remindersOf(ctx, { id, projectId, dueOn }, now);
    tasks += 1;
    if (reminders.length > 0) {
      // eslint-disable-next-line no-await-in-loop -- each task's reminders in their own transaction
      notices += await ctx.db.transaction(async (tx) => {
        const noted = await tx
          .insert(taskReminder)
          .values(reminders.map(({ userId, kind }) => ({ taskId: id, userId, kind, dueOn })))
          .onConflictDoNothing()
          .returning({ userId: taskReminder.userId, kind: taskReminder.kind });
        if (noted.length > 0) {
          await queueJobs(
            tx,
            taskUpdateJob,
            noted.map(({ userId, kind }) => ({
              taskId: id,
              userId,
              event: NEWS_OF_REMINDER[kind],
              entryId: null,
              byUserId: null,
              dueOn,
            })),
          );
        }
        return noted.length;
      });
    }
  }
  return { tasks, notices };
}
