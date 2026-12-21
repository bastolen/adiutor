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
import { and, asc, between, eq, gt, inArray, or } from 'drizzle-orm';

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

/**
 * How many tasks the job reads at a time: it reads the window page by page,
 * soonest due first, until it's through or its time is up, so a busy window
 * never keeps later tasks from their reminders.
 */
export const TASK_REMINDER_PAGE = 200;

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
 * project, once their own day and hour call for one and it wasn't noted
 * for them already (whose access then isn't read again). Stops at the
 * deadline, leaving whoever it didn't get to for the next run.
 *
 * @param ctx - Service context.
 * @param found - The task.
 * @param now - The moment of the run.
 * @param deadline - When to stop starting new work.
 * @returns Whom to remind of what.
 */
async function remindersOf(
  ctx: Pick<ServiceContext, 'db'>,
  found: DueTask,
  now: Date,
  deadline: Date,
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
  const noted = new Set(
    (
      await ctx.db
        .select({ userId: taskReminder.userId, kind: taskReminder.kind })
        .from(taskReminder)
        .where(and(eq(taskReminder.taskId, found.id), eq(taskReminder.dueOn, found.dueOn)))
    ).map(({ userId, kind }) => `${userId}:${kind}`),
  );
  const reminders: { userId: string; kind: TaskReminderKind }[] = [];
  for (const { id, timeZone } of zones) {
    if (Date.now() >= deadline.getTime()) {
      break;
    }
    // eslint-disable-next-line no-await-in-loop -- a handful of people, each in their own zone
    const zone = await recipientTimeZone(ctx, timeZone);
    const kind = taskReminderFor({
      dueOn: found.dueOn,
      today: todayIn(zone, now),
      hour: hourIn(zone, now),
    });
    // Only someone who reads the project now, and never about an archived one.
    if (
      kind !== null &&
      !noted.has(`${id}:${kind}`) &&
      // eslint-disable-next-line no-await-in-loop -- only for those a reminder is due for
      (await projectReadBy(ctx, id, found.projectId)) !== null
    ) {
      reminders.push({ userId: id, kind });
    }
  }
  return reminders;
}

/**
 * Notes a task's reminders and queues their emails, in one transaction: a
 * reminder noted already (by a run that overlapped) queues nothing.
 *
 * @param ctx - Service context.
 * @param found - The task.
 * @param reminders - Whom to remind of what.
 * @returns How many emails it queued.
 */
async function noteReminders(
  ctx: Pick<ServiceContext, 'db'>,
  found: DueTask,
  reminders: readonly { userId: string; kind: TaskReminderKind }[],
): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    // Held until the reminders are stored: a staff Admin may delete the task meanwhile.
    const [there] = await tx
      .select({ id: task.id })
      .from(task)
      .where(eq(task.id, found.id))
      .for('key share');
    if (!there) {
      return 0;
    }
    const noted = await tx
      .insert(taskReminder)
      .values(
        reminders.map(({ userId, kind }) => ({
          taskId: found.id,
          userId,
          kind,
          dueOn: found.dueOn,
        })),
      )
      .onConflictDoNothing()
      .returning({ userId: taskReminder.userId, kind: taskReminder.kind });
    if (noted.length > 0) {
      await queueJobs(
        tx,
        taskUpdateJob,
        noted.map(({ userId, kind }) => ({
          taskId: found.id,
          userId,
          event: NEWS_OF_REMINDER[kind],
          entryId: null,
          byUserId: null,
          dueOn: found.dueOn,
        })),
      );
    }
    return noted.length;
  });
}

/**
 * Reminds the people on open tasks of their due dates, for the hourly job:
 * notes each reminder that's due and wasn't noted yet, and queues its email
 * in the same transaction. Nothing while projects are off. It reads the
 * tasks due within {@link TASK_REMINDER_WINDOW_DAYS} days of today, soonest
 * first, {@link TASK_REMINDER_PAGE} at a time, until it's through them or
 * the deadline comes; the next run starts again, and finds what's noted.
 *
 * @param ctx - Service context.
 * @param deadline - When to stop starting new work.
 * @param now - The moment of the run.
 * @param pageSize - How many tasks to read at a time.
 * @returns How many tasks it looked at and how many emails it queued.
 */
export async function checkTaskReminders(
  ctx: Pick<ServiceContext, 'db'>,
  deadline: Date,
  now: Date = new Date(),
  pageSize: number = TASK_REMINDER_PAGE,
): Promise<{ tasks: number; notices: number }> {
  const done = { tasks: 0, notices: 0 };
  if (!(await readProjectsEnabled(ctx.db))) {
    return done;
  }
  // Every time zone's today is within a day of UTC's.
  const today = todayIn('UTC', now);
  const inWindow = and(
    inArray(task.status, [...OPEN_TASK_STATUSES]),
    between(
      task.dueOn,
      shiftDay(today, -TASK_REMINDER_WINDOW_DAYS),
      shiftDay(today, TASK_REMINDER_WINDOW_DAYS),
    ),
  );
  let after: { dueOn: string; id: string } | null = null;
  while (Date.now() < deadline.getTime()) {
    // eslint-disable-next-line no-await-in-loop -- page after page, until the deadline
    const page: (Omit<DueTask, 'dueOn'> & { dueOn: string | null })[] = await ctx.db
      .select({ id: task.id, projectId: task.projectId, dueOn: task.dueOn })
      .from(task)
      .where(
        after === null
          ? inWindow
          : and(
              inWindow,
              or(
                gt(task.dueOn, after.dueOn),
                and(eq(task.dueOn, after.dueOn), gt(task.id, after.id)),
              ),
            ),
      )
      .orderBy(asc(task.dueOn), asc(task.id))
      .limit(pageSize);
    for (const { id, projectId, dueOn } of page) {
      if (Date.now() >= deadline.getTime()) {
        return done;
      }
      // The window leaves out a task without a due date.
      if (dueOn !== null) {
        const found = { id, projectId, dueOn };
        // eslint-disable-next-line no-await-in-loop -- one task at a time, until the deadline
        const reminders = await remindersOf(ctx, found, now, deadline);
        done.tasks += 1;
        if (reminders.length > 0) {
          // eslint-disable-next-line no-await-in-loop -- each task's reminders in their own transaction
          done.notices += await noteReminders(ctx, found, reminders);
        }
        after = found;
      }
    }
    if (page.length < pageSize) {
      break;
    }
  }
  return done;
}
