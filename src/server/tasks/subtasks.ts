/**
 * @file Subtasks (decision 0088): a task broken down into tasks of its own
 * project, one level deep. Whoever works on the project (`project:work`,
 * `mayChangeSubtasks`) adds a new subtask (`createTask` with a parent), puts
 * a task of the project under another by its number ({@link addSubtask}) and
 * takes one off ({@link removeSubtask}). A subtask is a task like any other:
 * it has its own number, people, history and status, and nothing about it
 * moves with its parent's.
 *
 * The rules are `subtaskRefusal`'s, checked while both tasks are locked (the
 * parent and the subtask, in ID order, through `changeTask`'s
 * `alsoLockTasks`), so two changes to one pair take turns and a task can't
 * gain a parent and a subtask at once. The parent's history gets a
 * `subtasks` entry for each subtask added or removed, and the subtask a
 * `parent` entry when it's put under a parent or taken off one (a new
 * subtask gets none: creating a task leaves no entry). Each moves the last
 * activity of the task it's on.
 *
 * Every read of a parent or a subtask also requires it to be in the task's
 * own project, so no row could ever show one project's task in another.
 */
import { and, asc, count, eq } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { task, taskEntry } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_SUBTASKS } from '@/lib/input-rules';
import {
  formatTaskNumber,
  parseTaskReference,
  type SubtaskRefusal,
  subtaskRefusal,
  type TaskPriority,
  type TaskRelationChange,
  type TaskStatus,
  taskNumberInSearch,
} from '@/lib/tasks';
import { taskReferenceSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { getProjectAccess } from '../projects';
import { getTaskAccess, type TaskRow } from './access';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { loadAssigneesOfTasks, type TaskPersonRow } from './participants';

/** A task's parent, as a query joins it. */
const parentTask = alias(task, 'parent_task');

/** What adding or removing a subtask did. */
export interface SubtaskChangeResult {
  /** Whether anything changed: not for a subtask that was one of this task already, or wasn't. */
  changed: boolean;
  /** The subtask's number with its project's key, e.g. "WEB-7", for the page to say. */
  subtask: string;
}

/** Another task of the project, as a task's page names it: its number and its title. */
export interface RelatedTaskView {
  /** Its number with its project's key, e.g. "WEB-1". */
  reference: string;
  /** Its title, as it is now. */
  title: string;
}

/** A subtask, as its parent's page lists it, with its assignees as they're read. */
export interface SubtaskRow extends RelatedTaskView {
  /** Its status. */
  status: TaskStatus;
  /** Its priority. */
  priority: TaskPriority;
  /** Its due date (`YYYY-MM-DD`), or `null`. */
  dueOn: string | null;
  /** Who it's assigned to who still works on the project, as read. */
  assignees: TaskPersonRow[];
}

/**
 * The error for a refusal of `subtaskRefusal`, worded for the page.
 *
 * @param refusal - Why it can't be.
 * @param values - The tasks the message names.
 * @param values.task - The subtask's number.
 * @param values.parent - For one that's a subtask already, its parent's number.
 * @returns The error.
 */
function refusalError(
  refusal: SubtaskRefusal,
  values: { task: string; parent?: string },
): ServiceError {
  switch (refusal) {
    case 'alreadySubtask':
      return new ServiceError('invalid', 'errors.tasks.subtasks.alreadySubtask', {
        task: values.task,
        parent: values.parent ?? '',
      });
    case 'hasSubtasks':
      return new ServiceError('invalid', 'errors.tasks.subtasks.hasSubtasks', {
        task: values.task,
      });
    case 'full':
      return new ServiceError('invalid', 'errors.tasks.subtasks.full', { maximum: MAX_SUBTASKS });
    default:
      return new ServiceError('invalid', `errors.tasks.subtasks.${refusal}`);
  }
}

/**
 * Counts a task's subtasks, as the change's lock on it holds them.
 *
 * @param db - The change's transaction, with the task locked.
 * @param parentId - The task.
 * @returns How many it has.
 */
async function subtaskCount(db: DatabaseOrTransaction, parentId: string): Promise<number> {
  return firstRow(
    await db.select({ total: count() }).from(task).where(eq(task.parentId, parentId)),
    'the subtask count',
  ).total;
}

/**
 * Checks that a task may take a new subtask, under the lock on it.
 *
 * @param tx - The change's transaction, with the parent locked.
 * @param parent - The parent, as locked.
 * @throws {ServiceError} `invalid` when it's a subtask itself or holds as many as it may.
 */
export async function assertTakesSubtask(tx: DatabaseTransaction, parent: TaskRow): Promise<void> {
  const refusal = subtaskRefusal(parent, await subtaskCount(tx, parent.id));
  if (refusal !== null) {
    throw refusalError(refusal, { task: '' });
  }
}

/**
 * Records that a subtask was added to a parent or removed from it: an entry
 * in the parent's history, and, unless the subtask is new, one in the
 * subtask's. Each moves the last activity of its task to its moment.
 *
 * @param tx - The change's transaction, with both tasks locked (or the subtask new).
 * @param actor - Who made the change.
 * @param change - What happened.
 * @param change.parentId - The parent.
 * @param change.subtaskId - The subtask.
 * @param change.to - Whether it was added or removed.
 * @param change.onSubtask - Whether the subtask's history says so too: not for a new one.
 */
export async function recordSubtaskChange(
  tx: DatabaseTransaction,
  actor: Actor,
  {
    parentId,
    subtaskId,
    to,
    onSubtask,
  }: { parentId: string; subtaskId: string; to: TaskRelationChange; onSubtask: boolean },
): Promise<void> {
  const sides = [
    { taskId: parentId, kind: 'subtasks' as const, otherTaskId: subtaskId },
    ...(onSubtask ? [{ taskId: subtaskId, kind: 'parent' as const, otherTaskId: parentId }] : []),
  ];
  const stored = await tx
    .insert(taskEntry)
    .values(
      sides.map((side) => ({
        ...side,
        authorId: actor.id,
        toValue: to,
        createdAt: TASK_CHANGE_MOMENT,
      })),
    )
    .returning({ taskId: taskEntry.taskId, createdAt: taskEntry.createdAt });
  for (const { taskId, createdAt } of stored) {
    // eslint-disable-next-line no-await-in-loop -- One at a time on the change's transaction, whose connection runs one query at once.
    await tx.update(task).set({ lastActivityAt: createdAt }).where(eq(task.id, taskId));
  }
}

/**
 * Reads the number someone typed for a task of a project: "12", "#12" or
 * "WEB-12" in any case. A number after another key is refused as such, without
 * looking that key up, so nothing is learnt of other projects.
 *
 * @param typed - What was typed.
 * @param key - The project's key.
 * @returns The task's number in the project.
 * @throws {ServiceError} `invalid` (`errors.tasks.subtasks.otherProject`) after another key,
 *   (`errors.tasks.subtasks.unknown`) when it's no number.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
function typedNumber(typed: string, key: string): number {
  const read = taskNumberInSearch(taskReferenceSchema.parse(typed));
  if (read === null) {
    throw new ServiceError('invalid', 'errors.tasks.subtasks.unknown');
  }
  if (read.key !== null && read.key !== key) {
    throw new ServiceError('invalid', 'errors.tasks.subtasks.otherProject');
  }
  return Number(read.digits);
}

/**
 * Finds a task of a project by its number, without locking it.
 *
 * @param db - The database.
 * @param projectId - The project.
 * @param number - The task's number there.
 * @returns Its ID, or `null` when the project has no such task.
 */
async function taskIdOf(
  db: DatabaseOrTransaction,
  projectId: string,
  number: number,
): Promise<string | null> {
  const [found] = await db
    .select({ id: task.id })
    .from(task)
    .where(and(eq(task.projectId, projectId), eq(task.number, number)));
  return found?.id ?? null;
}

/**
 * Puts a task of the project under another as its subtask, by its number.
 * Refused for the task itself, a task of another project, a parent that's a
 * subtask itself or holds as many as it may, a task with subtasks of its
 * own, and one that's a subtask of another task already (it's taken off
 * there first, so nothing moves without being seen). A task that's a subtask
 * of this one already changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the project.
 * @param input - What the dialog sends.
 * @param input.task - The parent, as its address names it.
 * @param input.subtask - The task to put under it, as typed: "12", "#12" or "WEB-12".
 * @returns Whether it changed, and the subtask's number.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived or for a refusal (`errors.tasks.subtasks.*`), `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When nothing, or too much, was typed.
 */
export async function addSubtask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; subtask: string },
): Promise<SubtaskChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const { project } = access;
  const number = typedNumber(input.subtask, project.key);
  const reference = formatTaskNumber(project.key, number);
  await assertTaskChangeLimit(ctx, actor);
  const subtaskId = await taskIdOf(ctx.db, project.id, number);
  if (subtaskId === null) {
    throw new ServiceError('invalid', 'errors.tasks.subtasks.unknown');
  }
  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      const parent = locked.task;
      const subtask =
        subtaskId === parent.id ? parent : locked.others.find(({ id }) => id === subtaskId);
      if (!subtask) {
        throw new ServiceError('invalid', 'errors.tasks.subtasks.unknown');
      }
      if (subtask.parentId === parent.id) {
        return { changed: false, subtask: reference };
      }
      const refusal = subtaskRefusal(parent, await subtaskCount(tx, parent.id), {
        ...subtask,
        hasSubtasks: subtask.id !== parent.id && (await subtaskCount(tx, subtask.id)) > 0,
      });
      if (refusal !== null) {
        const [current] =
          refusal === 'alreadySubtask' && subtask.parentId !== null
            ? await tx
                .select({ number: task.number })
                .from(task)
                .where(and(eq(task.id, subtask.parentId), eq(task.projectId, project.id)))
            : [];
        throw refusalError(refusal, {
          task: reference,
          parent: current ? formatTaskNumber(project.key, current.number) : undefined,
        });
      }
      await tx.update(task).set({ parentId: parent.id }).where(eq(task.id, subtask.id));
      await recordSubtaskChange(tx, actor, {
        parentId: parent.id,
        subtaskId: subtask.id,
        to: 'added',
        onSubtask: true,
      });
      return { changed: true, subtask: reference };
    },
    { alsoLockTasks: [subtaskId] },
  );
}

/**
 * Takes a subtask off its parent: it stays a task of the project, of its own.
 * A task that isn't a subtask of this one (anymore) changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the project.
 * @param input - What the page sends.
 * @param input.task - The parent, as its address names it.
 * @param input.subtask - The subtask, as its address names it ("WEB-7").
 * @returns Whether it changed, and the subtask's number.
 * @throws {ServiceError} `signed_in_as`, `not_found` (also for a subtask the project doesn't
 *   have), `forbidden`, `invalid` while the project is archived, `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 */
export async function removeSubtask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; subtask: string },
): Promise<SubtaskChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const { project } = access;
  await assertTaskChangeLimit(ctx, actor);
  const named = parseTaskReference(input.subtask);
  const subtaskId =
    named === null || named.key !== project.key
      ? null
      : await taskIdOf(ctx.db, project.id, named.number);
  if (named === null || subtaskId === null) {
    throw notFoundError();
  }
  const reference = formatTaskNumber(project.key, named.number);
  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      const subtask = locked.others.find(({ id }) => id === subtaskId);
      if (!subtask || subtask.parentId !== locked.task.id) {
        return { changed: false, subtask: reference };
      }
      await tx.update(task).set({ parentId: null }).where(eq(task.id, subtask.id));
      await recordSubtaskChange(tx, actor, {
        parentId: locked.task.id,
        subtaskId: subtask.id,
        to: 'removed',
        onSubtask: true,
      });
      return { changed: true, subtask: reference };
    },
    { alsoLockTasks: [subtaskId] },
  );
}

/**
 * Finds the task a new subtask would go under, for the new-task form: one
 * the reader may add a subtask to now, in the project the form is for.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param projectKey - The project the form is for, as its address names it.
 * @param parentRef - The parent, as the form's address names it (`?parent=WEB-1`).
 * @returns Its number and title, or `null` when there's no such task in the project, it's a
 *   subtask itself, or the reader may not add subtasks to it.
 */
export async function taskForNewSubtask(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
  parentRef: string,
): Promise<RelatedTaskView | null> {
  try {
    const [{ project }, access] = await Promise.all([
      getProjectAccess(ctx.db, actor, projectKey),
      getTaskAccess(ctx.db, actor, parentRef),
    ]);
    const parent = access.task;
    return parent.projectId === project.id &&
      parent.parentId === null &&
      access.permissions.has('project:work')
      ? { reference: formatTaskNumber(project.key, parent.number), title: parent.title }
      : null;
  } catch (error) {
    if (error instanceof ServiceError) {
      return null;
    }
    throw error;
  }
}

/**
 * Loads a task's parent, as its page names it: only one in the same project.
 *
 * @param db - Database client.
 * @param found - The task.
 * @param key - Its project's key.
 * @returns The parent's number and title, or `null` for a task that isn't a subtask.
 */
export async function loadParent(
  db: DatabaseOrTransaction,
  found: TaskRow,
  key: string,
): Promise<RelatedTaskView | null> {
  if (found.parentId === null) {
    return null;
  }
  const [parent] = await db
    .select({ number: task.number, title: task.title })
    .from(task)
    .where(and(eq(task.id, found.parentId), eq(task.projectId, found.projectId)));
  return parent ? { reference: formatTaskNumber(key, parent.number), title: parent.title } : null;
}

/**
 * Loads a task's subtasks in the order they were numbered, each with who
 * it's assigned to: only those in the same project.
 *
 * @param db - Database client (the pool: it reads the assignees after the subtasks).
 * @param found - The task.
 * @param key - Its project's key.
 * @returns The subtasks.
 */
export async function loadSubtasks(
  db: DatabaseOrTransaction,
  found: TaskRow,
  key: string,
): Promise<SubtaskRow[]> {
  const rows = await db
    .select({
      id: task.id,
      number: task.number,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueOn: task.dueOn,
    })
    .from(task)
    .where(and(eq(task.parentId, found.id), eq(task.projectId, found.projectId)))
    .orderBy(asc(task.number));
  if (rows.length === 0) {
    return [];
  }
  const assignees = await loadAssigneesOfTasks(
    db,
    found.projectId,
    rows.map(({ id }) => id),
  );
  return rows.map(({ id, number, ...row }) => ({
    ...row,
    reference: formatTaskNumber(key, number),
    assignees: assignees.get(id) ?? [],
  }));
}

/**
 * The join that names a listed task's parent: the parent in the same
 * project, for the Tasks table and My tasks.
 *
 * @returns The parent's alias and the join's condition.
 */
export function parentJoin() {
  return {
    parent: parentTask,
    on: and(eq(parentTask.id, task.parentId), eq(parentTask.projectId, task.projectId)),
  };
}
