/**
 * @file A task's checklist (decision 0088): one list of short items, each
 * ticked or not, that whoever works on the project (`project:work`,
 * `mayChangeChecklist`) adds to, ticks and unticks, edits, moves and
 * removes, in any status of the task. Every reader of the task reads it,
 * with who ticked each item and when.
 *
 * Nothing about a checklist goes in the task's history, and it doesn't move
 * the task's last activity: a ticked item says who ticked it, the way an
 * edited text says it was edited. Each change goes through `changeTask`, so
 * it waits for the task's lock: ticking sends the state wanted and changes
 * nothing when the item has it already, an edit sends the text it started
 * from and is refused when someone changed it meanwhile, and a removed item
 * is deleted.
 */
import { and, asc, count, eq, max } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { taskChecklistItem, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_CHECKLIST_ITEMS } from '@/lib/input-rules';
import { idSchema, taskChecklistItemSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';

/** What a change to a checklist did. */
export interface ChecklistChangeResult {
  /** Whether anything changed. */
  changed: boolean;
}

/** An item of a checklist, with who ticked it as their account is joined. */
export interface ChecklistItemRow {
  /** Its ID, which the page sends back to change it. */
  id: string;
  /** What it says. */
  text: string;
  /** When it was ticked, or `null` while it isn't. */
  checkedAt: Date | null;
  /** Who ticked it: their account, or nobody's once it's gone. */
  checkedBy: { id: string | null; name: string | null; platformRole: string | null };
}

/**
 * The error for an item that isn't on the task's checklist (anymore).
 *
 * @returns The error.
 */
function goneError(): ServiceError {
  return new ServiceError('invalid', 'errors.tasks.checklist.gone');
}

/**
 * Reads an item's ID as the page sends it.
 *
 * @param item - The ID, unvalidated.
 * @returns The ID.
 * @throws {ServiceError} `invalid` (`errors.tasks.checklist.gone`) when it's no ID.
 */
function itemId(item: string): string {
  const parsed = idSchema.safeParse(item);
  if (!parsed.success) {
    throw goneError();
  }
  return parsed.data;
}

/**
 * Finds an item of the locked task's checklist.
 *
 * @param tx - The change's transaction, with the task locked.
 * @param taskId - The task.
 * @param id - The item.
 * @returns The item's row.
 * @throws {ServiceError} `invalid` (`errors.tasks.checklist.gone`) when the task has no such item.
 */
async function findItem(
  tx: DatabaseTransaction,
  taskId: string,
  id: string,
): Promise<typeof taskChecklistItem.$inferSelect> {
  const [found] = await tx
    .select()
    .from(taskChecklistItem)
    .where(and(eq(taskChecklistItem.taskId, taskId), eq(taskChecklistItem.id, id)));
  if (!found) {
    throw goneError();
  }
  return found;
}

/**
 * Adds an item to the end of a task's checklist, not ticked.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.text - What the item says.
 * @returns Whether it changed: always.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived or when the checklist is full (`errors.tasks.checklist.full`), `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When the text isn't valid.
 */
export async function addChecklistItem(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; text: string },
): Promise<ChecklistChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const text = taskChecklistItemSchema.parse(input.text);
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const { total, last } = firstRow(
      await tx
        .select({ total: count(), last: max(taskChecklistItem.position) })
        .from(taskChecklistItem)
        .where(eq(taskChecklistItem.taskId, locked.task.id)),
      'the checklist',
    );
    if (total >= MAX_CHECKLIST_ITEMS) {
      throw new ServiceError('invalid', 'errors.tasks.checklist.full', {
        maximum: MAX_CHECKLIST_ITEMS,
      });
    }
    await tx.insert(taskChecklistItem).values({
      taskId: locked.task.id,
      position: (last ?? 0) + 1,
      text,
      createdBy: actor.id,
    });
    return { changed: true };
  });
}

/**
 * Ticks an item of a task's checklist, or unticks it. Ticking notes who and
 * when; an item that's ticked (or not) already changes nothing, so two
 * people ticking it at once both get what they asked for.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.item - The item's ID.
 * @param input.checked - `yes` to tick it, anything else to untick it.
 * @returns Whether it changed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived or for an item the checklist doesn't have (`errors.tasks.checklist.gone`),
 *   `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
export async function tickChecklistItem(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; item: string; checked: string },
): Promise<ChecklistChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const id = itemId(input.item);
  const checked = input.checked === 'yes';
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const found = await findItem(tx, locked.task.id, id);
    if ((found.checkedAt !== null) === checked) {
      return { changed: false };
    }
    await tx
      .update(taskChecklistItem)
      .set(
        checked
          ? { checkedAt: TASK_CHANGE_MOMENT, checkedBy: actor.id }
          : { checkedAt: null, checkedBy: null },
      )
      .where(eq(taskChecklistItem.id, found.id));
    return { changed: true };
  });
}

/**
 * Changes what an item of a task's checklist says. The page sends the text
 * it started from: an edit someone made meanwhile is never overwritten.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.item - The item's ID.
 * @param input.text - What it should say.
 * @param input.was - What it said when the dialog opened.
 * @returns Whether it changed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived or for an item the checklist doesn't have, `conflict`
 *   (`errors.tasks.checklist.changed`) when it doesn't say `was` anymore, `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When the text isn't valid.
 */
export async function editChecklistItem(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; item: string; text: string; was: string },
): Promise<ChecklistChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const id = itemId(input.item);
  const text = taskChecklistItemSchema.parse(input.text);
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const found = await findItem(tx, locked.task.id, id);
    if (found.text !== input.was) {
      throw new ServiceError('conflict', 'errors.tasks.checklist.changed');
    }
    if (found.text === text) {
      return { changed: false };
    }
    await tx.update(taskChecklistItem).set({ text }).where(eq(taskChecklistItem.id, found.id));
    return { changed: true };
  });
}

/**
 * Moves an item of a task's checklist one place up or down, swapping places
 * with its neighbour. The first item doesn't move up, nor the last down.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.item - The item's ID.
 * @param input.direction - `up` or `down`.
 * @returns Whether it moved.
 * @throws {ServiceError} `signed_in_as`, `not_found` (also for another direction), `forbidden`,
 *   `invalid` while the project is archived or for an item the checklist doesn't have,
 *   `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
export async function moveChecklistItem(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; item: string; direction: string },
): Promise<ChecklistChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const id = itemId(input.item);
  if (input.direction !== 'up' && input.direction !== 'down') {
    throw notFoundError();
  }
  const step = input.direction === 'up' ? -1 : 1;
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const items = await tx
      .select({ id: taskChecklistItem.id, position: taskChecklistItem.position })
      .from(taskChecklistItem)
      .where(eq(taskChecklistItem.taskId, locked.task.id))
      .orderBy(asc(taskChecklistItem.position));
    const index = items.findIndex((item) => item.id === id);
    const found = items[index];
    if (!found) {
      throw goneError();
    }
    const neighbour = items[index + step];
    if (!neighbour) {
      return { changed: false };
    }
    // Through a free place (0), since no two items of a task may share one even for a moment.
    await tx
      .update(taskChecklistItem)
      .set({ position: 0 })
      .where(eq(taskChecklistItem.id, found.id));
    await tx
      .update(taskChecklistItem)
      .set({ position: found.position })
      .where(eq(taskChecklistItem.id, neighbour.id));
    await tx
      .update(taskChecklistItem)
      .set({ position: neighbour.position })
      .where(eq(taskChecklistItem.id, found.id));
    return { changed: true };
  });
}

/**
 * Removes an item from a task's checklist. One that's gone already changes
 * nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.item - The item's ID.
 * @returns Whether it was removed now.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
export async function removeChecklistItem(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; item: string },
): Promise<ChecklistChangeResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const id = itemId(input.item);
  await assertTaskChangeLimit(ctx, actor);
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    const removed = await tx
      .delete(taskChecklistItem)
      .where(and(eq(taskChecklistItem.taskId, locked.task.id), eq(taskChecklistItem.id, id)))
      .returning({ id: taskChecklistItem.id });
    return { changed: removed.length > 0 };
  });
}

/**
 * Loads a task's checklist in its order, each item with who ticked it.
 *
 * @param db - Database client.
 * @param taskId - The task.
 * @returns The items.
 */
export async function loadChecklist(
  db: DatabaseOrTransaction,
  taskId: string,
): Promise<ChecklistItemRow[]> {
  const rows = await db
    .select({
      id: taskChecklistItem.id,
      text: taskChecklistItem.text,
      checkedAt: taskChecklistItem.checkedAt,
      checkerId: user.id,
      checkerName: user.name,
      checkerRole: user.platformRole,
    })
    .from(taskChecklistItem)
    .leftJoin(user, eq(user.id, taskChecklistItem.checkedBy))
    .where(eq(taskChecklistItem.taskId, taskId))
    .orderBy(asc(taskChecklistItem.position));
  return rows.map(({ checkerId, checkerName, checkerRole, ...item }) => ({
    ...item,
    checkedBy: { id: checkerId, name: checkerName, platformRole: checkerRole },
  }));
}
