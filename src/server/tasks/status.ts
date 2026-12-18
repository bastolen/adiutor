/**
 * @file Changing a task's status and its details (decision 0088): whoever
 * works on the project (`project:work`) moves a task to any status, and
 * changes its title, priority, due date and estimate. Each change leaves an entry in
 * the task's history and moves its last activity. A change is made from
 * what the page showed (`from`, `was`): when someone changed the task
 * meanwhile, it's refused (`errors.tasks.changed`), so nobody overwrites a
 * change they never saw. A new status is news for the people on the task
 * (`tellPeopleOnTask`, decision 0091); the details are news for nobody.
 */
import { eq } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { task, taskEntry } from '@/db/schema';
import { minutesFromFields } from '@/lib/calendar';
import { isTaskEstimate, TASK_ESTIMATE_MAX_HOURS, type TaskChangeKind } from '@/lib/tasks';
import {
  taskDueSchema,
  taskPrioritySchema,
  taskStatusSchema,
  taskTitleSchema,
} from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { tellPeopleOnTask } from './tell-people';

/** What a change did. */
export interface TaskChangeResult {
  /** Whether anything changed. */
  changed: boolean;
}

/**
 * Records a change in a task's history and moves its last activity to its
 * last entry's moment.
 *
 * @param tx - The change's transaction, with the task locked.
 * @param actor - Who made the change.
 * @param taskId - The task.
 * @param changes - The changes, each with what it replaced and what it set (`null` for no due date).
 * @returns The entries' IDs, in the order of the changes.
 */
async function recordChanges(
  tx: DatabaseTransaction,
  actor: Actor,
  taskId: string,
  changes: readonly { kind: TaskChangeKind; from: string | null; to: string | null }[],
): Promise<string[]> {
  const stored = await tx
    .insert(taskEntry)
    .values(
      changes.map(({ kind, from, to }) => ({
        taskId,
        kind,
        authorId: actor.id,
        fromValue: from,
        toValue: to,
        createdAt: TASK_CHANGE_MOMENT,
      })),
    )
    .returning({ id: taskEntry.id, createdAt: taskEntry.createdAt });
  const latest = Math.max(...stored.map(({ createdAt }) => createdAt.getTime()));
  await tx
    .update(task)
    .set({ lastActivityAt: new Date(latest) })
    .where(eq(task.id, taskId));
  return stored.map(({ id }) => id);
}

/**
 * The error for a task someone changed since the page showed it.
 *
 * @returns The error.
 */
function changedMeanwhile(): ServiceError {
  return new ServiceError('conflict', 'errors.tasks.changed');
}

/**
 * Moves a task to another status. Any status may follow any other: a task
 * that's done can be opened again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.from - The status the page showed.
 * @param input.to - The new status.
 * @returns Whether it changed: not when it already had that status.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`, `conflict` when its status
 *   isn't `from` anymore.
 * @throws {ZodError} When a status isn't one.
 */
export async function changeTaskStatus(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; from: string; to: string },
): Promise<TaskChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const from = taskStatusSchema.parse(input.from);
  const to = taskStatusSchema.parse(input.to);
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    if (locked.task.status !== from) {
      throw changedMeanwhile();
    }
    if (from === to) {
      return { changed: false };
    }
    await tx.update(task).set({ status: to }).where(eq(task.id, locked.task.id));
    const [entryId] = await recordChanges(tx, actor, locked.task.id, [
      { kind: 'status', from, to },
    ]);
    if (entryId !== undefined) {
      await tellPeopleOnTask(tx, { task: locked.task, actorId: actor.id }, [
        { event: 'status', entryId },
      ]);
    }
    return { changed: true };
  });
}

/** A task's details as the Edit details dialog sends them. */
export interface TaskDetails {
  /** Its title. */
  title: string;
  /** Its priority (`TASK_PRIORITIES`). */
  priority: string;
  /** Its due date (`YYYY-MM-DD`), or `''` for none. */
  due: string;
}

/** A task's estimate as the Edit details dialog sends it, beside its other details. */
export interface TaskEstimateInput {
  /** The whole hours, as typed; empty with the minutes for no estimate. */
  hours: string;
  /** The minutes, as typed. */
  minutes: string;
  /** The estimate the dialog started from, in minutes; `''` for none. */
  was: string;
}

/**
 * Reads an estimate from its two fields: both empty for none, else from a
 * minute to `TASK_ESTIMATE_MAX_HOURS` hours.
 *
 * @param input - The fields, as typed.
 * @returns The estimate in minutes, or `null` for none.
 * @throws {ServiceError} `invalid` with `errors.tasks.estimate` for anything else.
 */
function typedEstimate(input: TaskEstimateInput): number | null {
  const typed = minutesFromFields(input.hours, input.minutes, TASK_ESTIMATE_MAX_HOURS);
  if (typed === undefined || (typed !== null && !isTaskEstimate(typed))) {
    throw new ServiceError('invalid', 'errors.tasks.estimate');
  }
  return typed;
}

/**
 * Reads the estimate the dialog started from: its minutes, or `''` for none.
 * Anything else was never shown, so the task changed meanwhile.
 *
 * @param was - The estimate, as sent.
 * @returns The estimate in minutes, or `null` for none.
 * @throws {ServiceError} `conflict` when it can't be one.
 */
function shownEstimate(was: string): number | null {
  const text = was.trim();
  if (text === '') {
    return null;
  }
  const minutes = /^\d{1,6}$/.test(text) ? Number(text) : Number.NaN;
  if (!isTaskEstimate(minutes)) {
    throw changedMeanwhile();
  }
  return minutes;
}

/**
 * An estimate as a history entry stores it: its minutes, or `null` for none.
 *
 * @param minutes - The estimate in minutes, or `null`.
 * @returns The value.
 */
function estimateValue(minutes: number | null): string | null {
  return minutes === null ? null : String(minutes);
}

/**
 * Changes a task's title, priority, due date and, when the dialog sends it,
 * its estimate. Each one that changed leaves its own entry in the history.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.was - The details the dialog started from.
 * @param input.estimate - The estimate and the one the dialog started from; left out, the
 *   estimate stays as it is.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`, `conflict` when a detail isn't
 *   what the dialog started from anymore.
 * @throws {ZodError} When a detail isn't valid.
 */
export async function updateTaskDetails(
  ctx: ServiceContext,
  actor: Actor,
  input: TaskDetails & { task: string; was: TaskDetails; estimate?: TaskEstimateInput },
): Promise<TaskChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const estimate = input.estimate && {
    to: typedEstimate(input.estimate),
    was: shownEstimate(input.estimate.was),
  };
  const title = taskTitleSchema.parse(input.title);
  const priority = taskPrioritySchema.parse(input.priority);
  const due = taskDueSchema.parse(input.due);
  const was = {
    title: taskTitleSchema.parse(input.was.title),
    priority: taskPrioritySchema.parse(input.was.priority),
    due: taskDueSchema.parse(input.was.due),
  };
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const now = locked.task;
    if (now.title !== was.title || now.priority !== was.priority || now.dueOn !== was.due) {
      throw changedMeanwhile();
    }
    if (estimate && now.estimateMinutes !== estimate.was) {
      throw changedMeanwhile();
    }
    const changes = [
      { kind: 'title' as const, from: now.title, to: title },
      { kind: 'priority' as const, from: now.priority, to: priority },
      { kind: 'due' as const, from: now.dueOn, to: due },
      ...(estimate
        ? [
            {
              kind: 'estimate' as const,
              from: estimateValue(now.estimateMinutes),
              to: estimateValue(estimate.to),
            },
          ]
        : []),
    ].filter(({ from, to }) => from !== to);
    if (changes.length === 0) {
      return { changed: false };
    }
    await tx
      .update(task)
      .set({ title, priority, dueOn: due, ...(estimate && { estimateMinutes: estimate.to }) })
      .where(eq(task.id, now.id));
    await recordChanges(tx, actor, now.id, changes);
    return { changed: true };
  });
}
