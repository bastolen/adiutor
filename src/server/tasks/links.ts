/**
 * @file Links between tasks (decision 0088): whoever works on the project
 * (`project:work`, `mayLinkTasks`) links two tasks of the project to each
 * other by the other's number ({@link linkTask}), as related or with one
 * blocking the other, and removes the link again ({@link unlinkTask}).
 * Nothing follows from a link by itself: a blocked task can still be
 * started, and no status moves with another's.
 *
 * A pair is linked once (`task_link`, lower ID first, the kind as seen from
 * that task), so changing how two tasks are linked means removing the link
 * and making it again. The rules are `taskLinkRefusal`'s, checked while both
 * tasks are locked (in ID order, through `changeTask`'s `alsoLockTasks`), so
 * two changes to one pair take turns and the limit holds. Both tasks' history
 * gets a `link` entry for each link made or removed, saying how they're
 * linked as seen from that task, and each moves its task's last activity.
 *
 * Every read of a link also requires the other task to be in the same
 * project, so no row could ever show one project's task in another.
 */
import { and, asc, count, eq, or } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { task, taskEntry, taskLink } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_TASK_LINKS } from '@/lib/input-rules';
import {
  formatTaskNumber,
  otherSideOfLink,
  parseTaskReference,
  type TaskLinkKind,
  type TaskLinkRefusal,
  taskLinkRefusal,
  type TaskRelationChange,
} from '@/lib/tasks';
import { taskLinkKindSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import type { TaskRow } from './access';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { loadAssigneesOfTasks } from './participants';
import type { SubtaskRow } from './subtasks';
import { taskIdOf, typedTaskNumber } from './typed-number';

/** The order a task's page lists its links in: what blocks it, what it blocks, what's related. */
const LINK_ORDER: Readonly<Record<TaskLinkKind, number>> = {
  blocked_by: 0,
  blocks: 1,
  related: 2,
};

/** What linking or unlinking two tasks did. */
export interface TaskLinkChangeResult {
  /** Whether anything changed: not for a link that was there already, or wasn't. */
  changed: boolean;
  /** The other task's number with its project's key, e.g. "WEB-7", for the page to say. */
  other: string;
}

/** A task linked to the one a page shows, with how, as seen from the shown task. */
export interface LinkedTaskRow extends SubtaskRow {
  /** How it's linked: related to the shown task, blocking it, or blocked by it. */
  kind: TaskLinkKind;
}

/**
 * A pair of tasks as `task_link` stores it: lower ID first, with the kind as
 * seen from that task. UUIDs written in lower case compare as text the way
 * Postgres compares them.
 *
 * @param oneId - The task the link is made from.
 * @param otherId - The task it's linked to.
 * @param kind - How, as seen from the first.
 * @returns The row's tasks and kind.
 */
function storedPair(
  oneId: string,
  otherId: string,
  kind: TaskLinkKind,
): { taskId: string; otherTaskId: string; kind: TaskLinkKind } {
  return oneId < otherId
    ? { taskId: oneId, otherTaskId: otherId, kind }
    : { taskId: otherId, otherTaskId: oneId, kind: otherSideOfLink(kind) };
}

/**
 * The link between two tasks, as seen from the first, if they're linked.
 *
 * @param tx - The change's transaction, with both tasks locked.
 * @param oneId - The task it's seen from.
 * @param otherId - The other task.
 * @returns How they're linked as seen from the first, or `null`.
 */
async function linkBetween(
  tx: DatabaseTransaction,
  oneId: string,
  otherId: string,
): Promise<TaskLinkKind | null> {
  const pair = storedPair(oneId, otherId, 'related');
  const [found] = await tx
    .select({ kind: taskLink.kind })
    .from(taskLink)
    .where(and(eq(taskLink.taskId, pair.taskId), eq(taskLink.otherTaskId, pair.otherTaskId)));
  if (!found) {
    return null;
  }
  return pair.taskId === oneId ? found.kind : otherSideOfLink(found.kind);
}

/**
 * Counts a task's links, as the change's lock on it holds them.
 *
 * @param tx - The change's transaction, with the task locked.
 * @param taskId - The task.
 * @returns How many tasks it's linked to.
 */
async function linkCount(tx: DatabaseTransaction, taskId: string): Promise<number> {
  return firstRow(
    await tx
      .select({ total: count() })
      .from(taskLink)
      .where(or(eq(taskLink.taskId, taskId), eq(taskLink.otherTaskId, taskId))),
    'the link count',
  ).total;
}

/**
 * The error for a refusal of `taskLinkRefusal`, worded for the page.
 *
 * @param refusal - Why it can't be.
 * @param other - The other task's number.
 * @returns The error.
 */
function refusalError(refusal: TaskLinkRefusal, other: string): ServiceError {
  switch (refusal) {
    case 'full':
      return new ServiceError('invalid', 'errors.tasks.links.full', { maximum: MAX_TASK_LINKS });
    case 'otherFull':
      return new ServiceError('invalid', 'errors.tasks.links.otherFull', {
        task: other,
        maximum: MAX_TASK_LINKS,
      });
    default:
      return new ServiceError('invalid', `errors.tasks.links.${refusal}`);
  }
}

/**
 * Records that two tasks were linked or unlinked: a `link` entry in each
 * one's history, saying how as seen from it, each moving its task's last
 * activity to its moment.
 *
 * @param tx - The change's transaction, with both tasks locked.
 * @param actor - Who made the change.
 * @param change - What happened.
 * @param change.oneId - The task the change was made from.
 * @param change.otherId - The other task.
 * @param change.kind - How they were linked, as seen from the first.
 * @param change.to - Whether the link was made or removed.
 */
async function recordLinkChange(
  tx: DatabaseTransaction,
  actor: Actor,
  {
    oneId,
    otherId,
    kind,
    to,
  }: { oneId: string; otherId: string; kind: TaskLinkKind; to: TaskRelationChange },
): Promise<void> {
  const stored = await tx
    .insert(taskEntry)
    .values(
      [
        { taskId: oneId, otherTaskId: otherId, linkKind: kind },
        { taskId: otherId, otherTaskId: oneId, linkKind: otherSideOfLink(kind) },
      ].map((side) => ({
        ...side,
        kind: 'link' as const,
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
 * Links a task to another task of its project, by the other's number.
 * Refused for the task itself, a task of another project, a pair that's
 * linked another way already (the link is removed first, so nothing changes
 * without being seen) and a task with as many links as it may have. A pair
 * linked the same way already changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the project.
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.other - The task to link it to, as typed: "12", "#12" or "WEB-12".
 * @param input.kind - How, as seen from the task (`TASK_LINK_KINDS`).
 * @returns Whether it changed, and the other task's number.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived or for a refusal (`errors.tasks.links.*`), `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When nothing, or too much, was typed, or for a kind there isn't.
 */
export async function linkTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; other: string; kind: string },
): Promise<TaskLinkChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const { project } = access;
  const kind = taskLinkKindSchema.parse(input.kind);
  const number = typedTaskNumber(input.other, project.key, 'links');
  const reference = formatTaskNumber(project.key, number);
  await assertTaskChangeLimit(ctx, actor);
  const otherId = await taskIdOf(ctx.db, project.id, number);
  if (otherId === null) {
    throw new ServiceError('invalid', 'errors.tasks.links.unknown');
  }
  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      const one = locked.task;
      const other = otherId === one.id ? one : locked.others.find(({ id }) => id === otherId);
      if (!other) {
        throw new ServiceError('invalid', 'errors.tasks.links.unknown');
      }
      if (other.id !== one.id) {
        const linked = await linkBetween(tx, one.id, other.id);
        if (linked === kind) {
          return { changed: false, other: reference };
        }
        if (linked !== null) {
          throw new ServiceError('invalid', 'errors.tasks.links.alreadyLinked', {
            task: reference,
          });
        }
      }
      const refusal = taskLinkRefusal(
        { id: one.id, projectId: one.projectId, links: await linkCount(tx, one.id) },
        {
          id: other.id,
          projectId: other.projectId,
          links: other.id === one.id ? 0 : await linkCount(tx, other.id),
        },
      );
      if (refusal !== null) {
        throw refusalError(refusal, reference);
      }
      await tx.insert(taskLink).values(storedPair(one.id, other.id, kind));
      await recordLinkChange(tx, actor, { oneId: one.id, otherId: other.id, kind, to: 'added' });
      return { changed: true, other: reference };
    },
    { alsoLockTasks: [otherId] },
  );
}

/**
 * Removes the link between two tasks of a project, whichever way they're
 * linked. Tasks that aren't linked (anymore) change nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.other - The linked task, as its address names it ("WEB-7").
 * @returns Whether it changed, and the other task's number.
 * @throws {ServiceError} `signed_in_as`, `not_found` (also for a task the project doesn't have),
 *   `forbidden`, `invalid` while the project is archived, `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 */
export async function unlinkTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; other: string },
): Promise<TaskLinkChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const { project } = access;
  await assertTaskChangeLimit(ctx, actor);
  const named = parseTaskReference(input.other);
  const otherId =
    named === null || named.key !== project.key
      ? null
      : await taskIdOf(ctx.db, project.id, named.number);
  if (named === null || otherId === null) {
    throw notFoundError();
  }
  const reference = formatTaskNumber(project.key, named.number);
  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      const one = locked.task;
      const other = locked.others.find(({ id }) => id === otherId);
      const linked = other ? await linkBetween(tx, one.id, other.id) : null;
      if (!other || linked === null) {
        return { changed: false, other: reference };
      }
      const pair = storedPair(one.id, other.id, linked);
      await tx
        .delete(taskLink)
        .where(and(eq(taskLink.taskId, pair.taskId), eq(taskLink.otherTaskId, pair.otherTaskId)));
      await recordLinkChange(tx, actor, {
        oneId: one.id,
        otherId: other.id,
        kind: linked,
        to: 'removed',
      });
      return { changed: true, other: reference };
    },
    { alsoLockTasks: [otherId] },
  );
}

/**
 * Loads the tasks linked to a task, as seen from it: those blocking it
 * first, then those it blocks, then the related ones, each in the order they
 * were numbered, with who they're assigned to. Only tasks of the same
 * project.
 *
 * @param db - Database client (the pool: it reads the assignees after the links).
 * @param found - The task.
 * @param key - Its project's key.
 * @returns The linked tasks.
 */
export async function loadLinkedTasks(
  db: DatabaseOrTransaction,
  found: TaskRow,
  key: string,
): Promise<LinkedTaskRow[]> {
  const rows = await db
    .select({
      id: task.id,
      number: task.number,
      title: task.title,
      status: task.status,
      priority: task.priority,
      dueOn: task.dueOn,
      lowerId: taskLink.taskId,
      kind: taskLink.kind,
    })
    .from(taskLink)
    .innerJoin(
      task,
      or(
        and(eq(taskLink.taskId, found.id), eq(task.id, taskLink.otherTaskId)),
        and(eq(taskLink.otherTaskId, found.id), eq(task.id, taskLink.taskId)),
      ),
    )
    .where(
      and(
        or(eq(taskLink.taskId, found.id), eq(taskLink.otherTaskId, found.id)),
        // Only a task of the same project, whatever a row says.
        eq(task.projectId, found.projectId),
      ),
    )
    .orderBy(asc(task.number));
  if (rows.length === 0) {
    return [];
  }
  const assignees = await loadAssigneesOfTasks(
    db,
    found.projectId,
    rows.map(({ id }) => id),
  );
  // Seen from the shown task: the other side of a row stored from the linked task.
  const linked = rows.map(({ id, number, lowerId, kind, ...row }) => ({
    ...row,
    kind: lowerId === found.id ? kind : otherSideOfLink(kind),
    reference: formatTaskNumber(key, number),
    assignees: assignees.get(id) ?? [],
  }));
  return linked.sort((a, b) => LINK_ORDER[a.kind] - LINK_ORDER[b.kind]);
}
