/**
 * @file Time on a task (decision 0093): whoever works on the project
 * (`project:work`) logs the time they worked on one of its tasks, and
 * corrects or removes their own; the project's lead and the staff Admins and
 * Managers who are its members (`project:work` with `project:edit`) also log
 * time for anyone who works on it, and correct or remove anyone's
 * (`mayLogTaskTimeForOthers`, `mayChangeTaskTime`). An entry is the time as
 * it was typed, never rounded, and nothing about it counts against a
 * company's reserved hours, reaches a report, a webhook or an email: it's
 * the task's own, apart from the time logged on requests (decision 0066).
 *
 * Each change is task work (`changeTask`), so it's refused while signed in
 * as someone and in an archived project, leaves a `time` entry in the task's
 * history with the entry as the change left it (`task_time_version`), and
 * doesn't move the task's last activity. A correction or removal is made
 * from the version the page showed, and refused when the time changed
 * meanwhile. A removed entry keeps its row. Who worked it never changes: a
 * correction is about the day, the time and what was done.
 *
 * Who it's logged for is named by their key in the project (`personKey`),
 * never a user ID, and must work on the project when it's logged
 * (`assignableIn`); someone who stops working on it keeps the time they
 * worked. Whoever a change writes a row about besides the actor is locked
 * with them (`alsoLock`, "Lock order" step 9).
 */
import { and, count, desc, eq, inArray, isNull } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { taskEntry, taskTime, taskTimeVersion, user } from '@/db/schema';
import { minutesFromFields, todayIn } from '@/lib/calendar';
import { firstRow } from '@/lib/defined';
import { TIME_EARLIEST_DAY, TIME_MAX_HOURS, TIME_MAX_MINUTES } from '@/lib/hours';
import { MAX_TASK_TIME_ENTRIES } from '@/lib/input-rules';
import { MENTION_KEY_LENGTH } from '@/lib/requests';
import { mayChangeTaskTime, mayLogTaskTimeForOthers, type TaskTimeChange } from '@/lib/tasks';
import { timeDaySchema, timeDescriptionSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, notFoundError, parseId, ServiceError } from '../errors';
import recipientTimeZone from '../recipient-time-zone';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { assignableIn } from './participants';
import personKey from './person-key';
import type { TaskChangeResult } from './status';

/** The Log time form's fields, as sent. */
export interface LogTaskTimeInput {
  /** The task, as its address names it. */
  task: string;
  /**
   * Who worked it, by their key in the project (`personKey`); empty for the
   * actor themselves, as is their own key.
   */
  worker: string;
  /** The day it was worked, `YYYY-MM-DD`. */
  day: string;
  /** The whole hours, as typed. */
  hours: string;
  /** The minutes, as typed. */
  minutes: string;
  /** What was done. */
  description: string;
}

/** The Change form's fields, as sent: the time as it should be, and which entry and version. */
export interface ChangeTaskTimeInput extends Omit<LogTaskTimeInput, 'worker'> {
  /** The time's ID. */
  time: string;
  /** Its version when the form opened: a change made meanwhile refuses this one. */
  version: number;
}

/** Which time to remove, and its version when the page showed it. */
export interface RemoveTaskTimeInput {
  /** The task, as its address names it. */
  task: string;
  /** The time's ID. */
  time: string;
  /** Its version when the page showed it: a change made meanwhile refuses the removal. */
  version: number;
}

/** What an entry of time holds, as it's stored now and in each of its versions. */
interface TimeValues {
  /** Who worked it, while their account exists. */
  userId: string | null;
  /** The day, `YYYY-MM-DD`. */
  workedOn: string;
  /** How long, in minutes. */
  minutes: number;
  /** What was done. */
  description: string;
}

/**
 * The error for a worker who doesn't work on the project.
 *
 * @returns The error.
 */
function notWorker(): ServiceError {
  return new ServiceError('invalid', 'errors.tasks.time.notWorker');
}

/**
 * Reads the time worked from its two fields: at least a minute, at most a
 * day, as on a request.
 *
 * @param hours - The whole hours, as typed.
 * @param minutes - The minutes, as typed.
 * @returns The time in minutes.
 * @throws {ServiceError} `invalid` with `errors.time.amount` for anything else.
 */
function workedMinutes(hours: string, minutes: string): number {
  const worked = minutesFromFields(hours, minutes, TIME_MAX_HOURS);
  if (worked === null || worked === undefined || worked > TIME_MAX_MINUTES) {
    throw new ServiceError('invalid', 'errors.time.amount');
  }
  return worked;
}

/**
 * Reads the day the time was worked: today or a day that has passed in the
 * actor's own time zone (their saved one, else Adiutor's default), from
 * `TIME_EARLIEST_DAY` on.
 *
 * @param ctx - Service context.
 * @param actor - Who logs it.
 * @param input - The day, as sent.
 * @returns The day.
 * @throws {ServiceError} `invalid` with `errors.time.day` for a day to come or too long ago.
 * @throws {ZodError} When it isn't a day of the calendar.
 */
async function workedDay(ctx: ServiceContext, actor: Actor, input: string): Promise<string> {
  const day = timeDaySchema.parse(input);
  const today = todayIn(await recipientTimeZone(ctx, actor.timeZone));
  if (day < TIME_EARLIEST_DAY || day > today) {
    throw new ServiceError('invalid', 'errors.time.day');
  }
  return day;
}

/**
 * Reads the version a page showed: a whole number from 1. Anything else was
 * never shown, so it's a change made meanwhile.
 *
 * @param version - The version, as sent.
 * @returns The version.
 * @throws {ServiceError} `conflict` with `errors.tasks.time.changed` when it can't be one.
 */
function shownVersion(version: number): number {
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new ServiceError('conflict', 'errors.tasks.time.changed');
  }
  return version;
}

/**
 * Finds time on a task, before the change starts: who worked it, so the
 * change can lock them too, and that it's on this task at all.
 *
 * @param db - Database client.
 * @param taskId - The task.
 * @param id - The time's ID, as given.
 * @returns Its ID, who worked it (`null` once their account is gone) and the day it was worked.
 * @throws {ServiceError} `not_found` when the task has no such time.
 */
async function findTime(
  db: DatabaseOrTransaction,
  taskId: string,
  id: string,
): Promise<{ id: string; userId: string | null; workedOn: string }> {
  const timeId = parseId(id);
  const [found] = await db
    .select({ userId: taskTime.userId, workedOn: taskTime.workedOn })
    .from(taskTime)
    .where(and(eq(taskTime.id, timeId), eq(taskTime.taskId, taskId)));
  if (!found) {
    throw notFoundError();
  }
  return { id: timeId, userId: found.userId, workedOn: found.workedOn };
}

/**
 * Locks time on a task for a change, after the task's row, and refuses the
 * change when it was changed or removed since the page showed it, or since
 * it was found. It's looked for on the task again, as it was found.
 *
 * @param tx - The change's transaction, with the task locked.
 * @param taskId - The task.
 * @param time - The time, as it was found.
 * @param time.id - Its ID.
 * @param time.userId - Who worked it when it was found.
 * @param version - Its version when the page showed it.
 * @returns The time as it's stored, with its version.
 * @throws {ServiceError} `conflict` with `errors.tasks.time.changed` when it changed meanwhile.
 */
async function lockTime(
  tx: DatabaseTransaction,
  taskId: string,
  time: { id: string; userId: string | null },
  version: number,
): Promise<TimeValues & { version: number }> {
  const [current] = await tx
    .select({
      userId: taskTime.userId,
      workedOn: taskTime.workedOn,
      minutes: taskTime.minutes,
      description: taskTime.description,
      version: taskTime.version,
      removedAt: taskTime.removedAt,
    })
    .from(taskTime)
    .where(and(eq(taskTime.id, time.id), eq(taskTime.taskId, taskId)))
    .for('update');
  if (
    !current ||
    current.removedAt !== null ||
    current.version !== version ||
    current.userId !== time.userId
  ) {
    throw new ServiceError('conflict', 'errors.tasks.time.changed');
  }
  const { removedAt, ...values } = current;
  return values;
}

/**
 * Adds a `time` entry to a task's history, and the version of the time it
 * leaves. Nobody is emailed about it, and the task's last activity stays.
 *
 * @param tx - The change's transaction, with the task locked.
 * @param actor - Who made the change.
 * @param taskId - The task.
 * @param change - What happened to the time.
 * @param version - The time as the change left it: its ID, version and values.
 */
async function recordTimeChange(
  tx: DatabaseTransaction,
  actor: Actor,
  taskId: string,
  change: TaskTimeChange,
  version: TimeValues & { timeId: string; version: number },
): Promise<void> {
  const entry = firstRow(
    await tx
      .insert(taskEntry)
      .values({
        taskId,
        kind: 'time',
        authorId: actor.id,
        toValue: change,
        createdAt: TASK_CHANGE_MOMENT,
      })
      .returning({ id: taskEntry.id }),
    'the time entry',
  );
  await tx
    .insert(taskTimeVersion)
    .values({ ...version, entryId: entry.id, createdAt: TASK_CHANGE_MOMENT });
}

/**
 * Logs time worked on a task: the actor's own, or, for the project's lead
 * and the staff Admins and Managers who are its members
 * (`mayLogTaskTimeForOthers`), someone else's who works on the project. The
 * day must have passed or be today in the actor's time zone (from 2000 on),
 * the time between a minute and a day, and what was done one line of text.
 * A task holds at most `MAX_TASK_TIME_ENTRIES` entries that aren't removed.
 * Whoever it's logged for is locked with the actor (`alsoLock`) and checked
 * as they are by then, and so is the actor's right to log for them.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - The form's fields.
 * @returns The time's ID.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the task,
 *   `forbidden` without `project:work` (or without the right to log for someone else), `invalid`
 *   while the project is archived, when the time isn't one (`errors.time.amount`), the day is
 *   still to come or too long ago (`errors.time.day`), the key stands for nobody who works on
 *   the project (`errors.tasks.time.notWorker`) or the task holds as many entries as it may
 *   (`errors.tasks.time.full`), `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When the key is too long to be one, the day isn't one, or what was done
 *   isn't one line of 1 to 300 characters.
 */
export async function logTaskTime(
  ctx: ServiceContext,
  actor: Actor,
  input: LogTaskTimeInput,
): Promise<{ id: string }> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  await assertTaskChangeLimit(ctx, actor);
  const projectId = access.project.id;
  const key = input.worker.trim();
  if (key.length > MENTION_KEY_LENGTH) {
    throw notWorker();
  }
  let worker = actor.id;
  if (key !== '' && key !== personKey(projectId, actor.id)) {
    if (!mayLogTaskTimeForOthers(access.permissions)) {
      throw forbiddenError();
    }
    const offered = (await assignableIn(ctx.db, projectId)).find(
      ({ id }) => personKey(projectId, id) === key,
    );
    if (!offered) {
      throw notWorker();
    }
    worker = offered.id;
  }
  const forSomeoneElse = worker !== actor.id;
  const minutes = workedMinutes(input.hours, input.minutes);
  const day = await workedDay(ctx, actor, input.day);
  const description = timeDescriptionSchema.parse(input.description);

  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      if (forSomeoneElse) {
        // As the actor and the worker are by now, with their rows locked.
        if (!mayLogTaskTimeForOthers(locked.permissions)) {
          throw forbiddenError();
        }
        if ((await assignableIn(tx, locked.project.id, [worker])).length === 0) {
          throw notWorker();
        }
      }
      const [held] = await tx
        .select({ entries: count() })
        .from(taskTime)
        .where(and(eq(taskTime.taskId, locked.task.id), isNull(taskTime.removedAt)));
      if ((held?.entries ?? 0) >= MAX_TASK_TIME_ENTRIES) {
        throw new ServiceError('invalid', 'errors.tasks.time.full', {
          maximum: MAX_TASK_TIME_ENTRIES,
        });
      }
      const values = { userId: worker, workedOn: day, minutes, description };
      const logged = firstRow(
        await tx
          .insert(taskTime)
          .values({ taskId: locked.task.id, ...values, createdAt: TASK_CHANGE_MOMENT })
          .returning({ id: taskTime.id, version: taskTime.version }),
        'the logged time',
      );
      await recordTimeChange(tx, actor, locked.task.id, 'logged', {
        timeId: logged.id,
        version: logged.version,
        ...values,
      });
      return { id: logged.id };
    },
    { alsoLock: forSomeoneElse ? [worker] : [] },
  );
}

/**
 * Corrects time on a task: the day, the time worked and what was done, with
 * the same rules as logging it; who worked it stays. Refused when the time
 * was changed or removed since the form opened. A correction that changes
 * nothing changes nothing, and leaves no entry. Anyone who logs time
 * corrects their own; the project's lead and the staff Admins and Managers
 * who are its members also anyone else's, also of someone who no longer
 * works on it, who's locked with the actor (`alsoLock`).
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - The form's fields.
 * @returns Whether the time changed.
 * @throws {ServiceError} As {@link logTaskTime}, and `not_found` when the task has no such time,
 *   `forbidden` for someone else's time without the right to change it, `conflict` when it was
 *   changed or removed meanwhile (`errors.tasks.time.changed`).
 * @throws {ZodError} As {@link logTaskTime}.
 */
export async function changeTaskTime(
  ctx: ServiceContext,
  actor: Actor,
  input: ChangeTaskTimeInput,
): Promise<TaskChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  await assertTaskChangeLimit(ctx, actor);
  const found = await findTime(ctx.db, access.task.id, input.time);
  const own = found.userId === actor.id;
  if (!mayChangeTaskTime(access.permissions, own)) {
    throw forbiddenError();
  }
  const version = shownVersion(input.version);
  const minutes = workedMinutes(input.hours, input.minutes);
  // A correction that keeps the day isn't checked against today again: it may be today in the
  // zone of whoever logged it (the stored day is confirmed under the lock).
  const day =
    timeDaySchema.parse(input.day) === found.workedOn
      ? found.workedOn
      : await workedDay(ctx, actor, input.day);
  const description = timeDescriptionSchema.parse(input.description);

  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      if (!mayChangeTaskTime(locked.permissions, own)) {
        throw forbiddenError();
      }
      const current = await lockTime(tx, locked.task.id, found, version);
      if (
        current.workedOn === day &&
        current.minutes === minutes &&
        current.description === description
      ) {
        return { changed: false };
      }
      const values = { userId: current.userId, workedOn: day, minutes, description };
      const next = current.version + 1;
      await tx
        .update(taskTime)
        .set({ workedOn: day, minutes, description, version: next })
        .where(eq(taskTime.id, found.id));
      await recordTimeChange(tx, actor, locked.task.id, 'changed', {
        timeId: found.id,
        version: next,
        ...values,
      });
      return { changed: true };
    },
    { alsoLock: !own && found.userId !== null ? [found.userId] : [] },
  );
}

/**
 * Removes time from a task: it no longer shows or adds up, and its row stays,
 * with a last version that says it was removed. Refused when the time was
 * changed or removed since the page showed it. Anyone who logs time removes
 * their own; the project's lead and the staff Admins and Managers who are
 * its members also anyone else's.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - Which time, and its version.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the task or it
 *   has no such time, `forbidden` without `project:work` (or the right to change someone else's
 *   time), `invalid` while the project is archived, `conflict` when it was changed or removed
 *   meanwhile (`errors.tasks.time.changed`), `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
export async function removeTaskTime(
  ctx: ServiceContext,
  actor: Actor,
  input: RemoveTaskTimeInput,
): Promise<void> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  await assertTaskChangeLimit(ctx, actor);
  const found = await findTime(ctx.db, access.task.id, input.time);
  const own = found.userId === actor.id;
  if (!mayChangeTaskTime(access.permissions, own)) {
    throw forbiddenError();
  }
  const version = shownVersion(input.version);

  await changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      if (!mayChangeTaskTime(locked.permissions, own)) {
        throw forbiddenError();
      }
      const { version: was, ...values } = await lockTime(tx, locked.task.id, found, version);
      const next = was + 1;
      await tx
        .update(taskTime)
        .set({ removedAt: TASK_CHANGE_MOMENT, version: next })
        .where(eq(taskTime.id, found.id));
      await recordTimeChange(tx, actor, locked.task.id, 'removed', {
        timeId: found.id,
        version: next,
        ...values,
      });
    },
    { alsoLock: !own && found.userId !== null ? [found.userId] : [] },
  );
}

/** An entry of time on a task as {@link loadTaskTime} reads it, with who worked it. */
export interface TaskTimeRow extends TimeValues {
  /** Its ID. */
  id: string;
  /** Its version, which a correction or removal sends back. */
  version: number;
  /** Who worked it: their name, while their account exists. */
  workerName: string | null;
  /** Their staff role, or `null`. */
  workerRole: string | null;
}

/**
 * Reads the time on a task that isn't removed, for its page: the latest day
 * first, then the latest logged. A task holds at most
 * `MAX_TASK_TIME_ENTRIES` of them.
 *
 * @param db - Database client.
 * @param taskId - The task.
 * @returns The entries.
 */
export async function loadTaskTime(
  db: DatabaseOrTransaction,
  taskId: string,
): Promise<TaskTimeRow[]> {
  return db
    .select({
      id: taskTime.id,
      version: taskTime.version,
      userId: taskTime.userId,
      workerName: user.name,
      workerRole: user.platformRole,
      workedOn: taskTime.workedOn,
      minutes: taskTime.minutes,
      description: taskTime.description,
    })
    .from(taskTime)
    .leftJoin(user, eq(user.id, taskTime.userId))
    .where(and(eq(taskTime.taskId, taskId), isNull(taskTime.removedAt)))
    .orderBy(desc(taskTime.workedOn), desc(taskTime.id))
    .limit(MAX_TASK_TIME_ENTRIES);
}

/** What a `time` entry of the history set, as {@link timeOfEntries} reads it. */
export interface EntryTimeRow extends Omit<TaskTimeRow, 'id' | 'version'> {
  /** The `time` entry. */
  entryId: string;
}

/**
 * Reads what the `time` entries of a task's history set: the time as each
 * change left it, with who worked it.
 *
 * @param db - Database client.
 * @param entryIds - The `time` entries shown.
 * @returns What each set, in no order.
 */
export async function timeOfEntries(
  db: DatabaseOrTransaction,
  entryIds: readonly string[],
): Promise<EntryTimeRow[]> {
  if (entryIds.length === 0) {
    return [];
  }
  return db
    .select({
      entryId: taskTimeVersion.entryId,
      userId: taskTimeVersion.userId,
      workerName: user.name,
      workerRole: user.platformRole,
      workedOn: taskTimeVersion.workedOn,
      minutes: taskTimeVersion.minutes,
      description: taskTimeVersion.description,
    })
    .from(taskTimeVersion)
    .leftJoin(user, eq(user.id, taskTimeVersion.userId))
    .where(inArray(taskTimeVersion.entryId, [...entryIds]));
}
