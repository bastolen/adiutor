/**
 * @file Integration tests for a task's checklist (decision 0088): adding
 * items in order up to the limit, ticking them (once, whoever asks twice),
 * editing one from the text it said, moving them up and down and removing
 * them, in any status of the task, without an entry in its history or a
 * change of its last activity; what every reader of the task reads of it;
 * and who may change it.
 */
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, task, taskChecklistItem, taskEntry } from '@/db/schema';
import { MAX_CHECKLIST_ITEMS, TASK_CHECKLIST_ITEM_MAX_LENGTH } from '@/lib/input-rules';

import { inSequence, signedInAs, storeTask } from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import {
  addChecklistItem,
  editChecklistItem,
  moveChecklistItem,
  removeChecklistItem,
  tickChecklistItem,
} from './checklist';
import { getTask } from './detail';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

/** When the task was last active before the tests. */
const LAST_ACTIVE = new Date('2026-12-01T09:00:00Z');

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id, { lastActivityAt: LAST_ACTIVE })).id;
  ref = `${world.key}-1`;
});

/**
 * Reads the task's checklist as it's stored, in its order.
 *
 * @param id - The task; the world's by default.
 * @returns Each item's ID, text, place and who ticked it.
 */
async function items(id = taskId) {
  return db
    .select({
      id: taskChecklistItem.id,
      text: taskChecklistItem.text,
      position: taskChecklistItem.position,
      checkedBy: taskChecklistItem.checkedBy,
      checked: taskChecklistItem.checkedAt,
    })
    .from(taskChecklistItem)
    .where(eq(taskChecklistItem.taskId, id))
    .orderBy(asc(taskChecklistItem.position));
}

/**
 * The checklist's texts in order.
 *
 * @returns The texts.
 */
async function texts(): Promise<string[]> {
  return (await items()).map(({ text }) => text);
}

/**
 * Adds items to the task's checklist as the worker.
 *
 * @param added - What they say, in order.
 * @returns The items' IDs, in order.
 */
async function add(...added: string[]): Promise<string[]> {
  for (const text of added) {
    // eslint-disable-next-line no-await-in-loop -- In order.
    await addChecklistItem(ctx, world.worker, { task: ref, text });
  }
  return (await items()).map(({ id }) => id);
}

/**
 * How a change ends.
 *
 * @param run - The change.
 * @returns What it returned as JSON, or the service error's code and message.
 */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await run());
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

/**
 * Checks that the checklist's changes left nothing in the task's history and
 * didn't move its last activity.
 */
async function expectHistoryUntouched(): Promise<void> {
  expect(await db.select().from(taskEntry).where(eq(taskEntry.taskId, taskId))).toEqual([]);
  const [row] = await db
    .select({ lastActivityAt: task.lastActivityAt })
    .from(task)
    .where(eq(task.id, taskId));
  expect(row?.lastActivityAt).toEqual(LAST_ACTIVE);
}

describe('addChecklistItem', () => {
  it('adds items to the end, cleaned, up to the limit', async () => {
    await addChecklistItem(ctx, world.worker, { task: ref, text: '  Pick the photos ' });
    await addChecklistItem(ctx, world.staff, { task: ref, text: 'Ask for the copy' });
    expect(await items()).toEqual([
      expect.objectContaining({ text: 'Pick the photos', position: 1, checked: null }),
      expect.objectContaining({ text: 'Ask for the copy', position: 2, checked: null }),
    ]);
    const [first] = await db
      .select({ createdBy: taskChecklistItem.createdBy })
      .from(taskChecklistItem)
      .where(eq(taskChecklistItem.position, 1));
    expect(first?.createdBy).toBe(world.worker.id);
    await db.insert(taskChecklistItem).values(
      Array.from({ length: MAX_CHECKLIST_ITEMS - 2 }, (_, index) => ({
        taskId,
        position: index + 3,
        text: `Item ${index + 3}`,
      })),
    );
    await expect(
      addChecklistItem(ctx, world.worker, { task: ref, text: 'One too many' }),
    ).rejects.toMatchObject({
      key: 'errors.tasks.checklist.full',
      values: { maximum: MAX_CHECKLIST_ITEMS },
    });
    await expectHistoryUntouched();
  });

  it('refuses an empty item, a long one and hidden characters', async () => {
    for (const text of [
      '   ',
      'x'.repeat(TASK_CHECKLIST_ITEM_MAX_LENGTH + 1),
      'Pick\u0007 the photos',
    ]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      await expect(addChecklistItem(ctx, world.worker, { task: ref, text })).rejects.toBeInstanceOf(
        ZodError,
      );
    }
    expect(await texts()).toEqual([]);
  });
});

describe('tickChecklistItem', () => {
  it('ticks and unticks an item, noting who, and changes nothing the second time', async () => {
    const [first] = await add('Pick the photos');
    /**
     * Someone's ticking or unticking of the item.
     *
     * @param actor - Who ticks it.
     * @param checked - `yes` to tick it.
     * @returns The change.
     */
    const tick = (actor: Actor, checked: string) =>
      tickChecklistItem(ctx, actor, { task: ref, item: first ?? '', checked });
    expect(await tick(world.staff, 'yes')).toEqual({ changed: true });
    // Someone who ticked it at the same moment gets what they asked for.
    expect(await tick(world.worker, 'yes')).toEqual({ changed: false });
    expect(await items()).toEqual([
      expect.objectContaining({ checkedBy: world.staff.id, checked: expect.any(Date) }),
    ]);
    expect(await tick(world.worker, 'no')).toEqual({ changed: true });
    expect(await tick(world.worker, '')).toEqual({ changed: false });
    expect(await items()).toEqual([expect.objectContaining({ checkedBy: null, checked: null })]);
    await expectHistoryUntouched();
  });

  it('finds no item that isn’t on this task’s checklist', async () => {
    const other = await storeTask(db, world.project.id);
    await addChecklistItem(ctx, world.worker, { task: `${world.key}-2`, text: 'Elsewhere' });
    const [elsewhere] = await items(other.id);
    expect(
      await inSequence(
        [elsewhere?.id ?? '', 'not-an-id', '0190f1c6-0000-7000-8000-000000000000'],
        (item) =>
          outcome(() => tickChecklistItem(ctx, world.worker, { task: ref, item, checked: 'yes' })),
      ),
    ).toEqual(Array(3).fill('invalid: errors.tasks.checklist.gone'));
    expect((await items(other.id))[0]?.checked).toBeNull();
  });
});

describe('editChecklistItem', () => {
  it('changes what an item says, from what it said', async () => {
    const [first] = await add('Pick the photos');
    const item = first ?? '';
    expect(
      await editChecklistItem(ctx, world.staff, {
        task: ref,
        item,
        was: 'Pick the photos',
        text: 'Pick the photos',
      }),
    ).toEqual({ changed: false });
    expect(
      await editChecklistItem(ctx, world.staff, {
        task: ref,
        item,
        was: 'Pick the photos',
        text: ' Pick three photos ',
      }),
    ).toEqual({ changed: true });
    expect(
      await outcome(() =>
        editChecklistItem(ctx, world.worker, {
          task: ref,
          item,
          was: 'Pick the photos',
          text: 'Pick two photos',
        }),
      ),
    ).toBe('conflict: errors.tasks.checklist.changed');
    expect(await texts()).toEqual(['Pick three photos']);
    await expect(
      editChecklistItem(ctx, world.staff, { task: ref, item, was: 'Pick three photos', text: '' }),
    ).rejects.toBeInstanceOf(ZodError);
    await expectHistoryUntouched();
  });
});

describe('moveChecklistItem', () => {
  it('swaps an item with its neighbour, and leaves the first up and the last down', async () => {
    const [first, second, third] = await add('Pick the photos', 'Ask for the copy', 'Check it');
    /**
     * The worker's move of an item.
     *
     * @param item - The item.
     * @param direction - `up` or `down`.
     * @returns The change.
     */
    const move = (item: string | undefined, direction: string) =>
      moveChecklistItem(ctx, world.worker, { task: ref, item: item ?? '', direction });
    expect(await move(third, 'up')).toEqual({ changed: true });
    expect(await texts()).toEqual(['Pick the photos', 'Check it', 'Ask for the copy']);
    expect(await move(first, 'down')).toEqual({ changed: true });
    expect(await texts()).toEqual(['Check it', 'Pick the photos', 'Ask for the copy']);
    expect(await move(third, 'up')).toEqual({ changed: false });
    expect(await move(second, 'down')).toEqual({ changed: false });
    expect(await outcome(() => move(second, 'sideways'))).toBe('not_found: errors.notFound');
    expect((await items()).map(({ position }) => position)).toEqual([1, 2, 3]);
    await expectHistoryUntouched();
  });
});

describe('removeChecklistItem', () => {
  it('removes an item, and changes nothing for one that’s gone', async () => {
    const [first, second] = await add('Pick the photos', 'Ask for the copy');
    /**
     * A staff member's removal of an item.
     *
     * @param item - The item.
     * @returns The change.
     */
    const remove = (item: string | undefined) =>
      removeChecklistItem(ctx, world.staff, { task: ref, item: item ?? '' });
    expect(await remove(first)).toEqual({ changed: true });
    expect(await remove(first)).toEqual({ changed: false });
    expect(await texts()).toEqual(['Ask for the copy']);
    // A new item goes after the last one, whatever places are free before it.
    await add('Check it');
    expect((await items()).map(({ text, position }) => [text, position])).toEqual([
      ['Ask for the copy', 2],
      ['Check it', 3],
    ]);
    expect(await remove(second)).toEqual({ changed: true });
    await expectHistoryUntouched();
  });
});

describe('who may change a checklist', () => {
  it('lets whoever works on the project change it in any status, and refuses everyone else', async () => {
    const [first] = await add('Pick the photos');
    await db.update(task).set({ status: 'done' }).where(eq(task.id, taskId));
    const item = first ?? '';
    /**
     * Each change to the checklist by someone.
     *
     * @param actor - Who changes it.
     * @returns How each ended.
     */
    const tryAll = async (actor: Actor) => [
      await outcome(() => addChecklistItem(ctx, actor, { task: ref, text: 'More' })),
      await outcome(() => tickChecklistItem(ctx, actor, { task: ref, item, checked: 'yes' })),
      await outcome(() =>
        editChecklistItem(ctx, actor, { task: ref, item, was: 'Pick the photos', text: 'Pick' }),
      ),
      await outcome(() => moveChecklistItem(ctx, actor, { task: ref, item, direction: 'down' })),
      await outcome(() => removeChecklistItem(ctx, actor, { task: ref, item })),
    ];
    for (const actor of [world.follower, world.watcher, world.finance, world.manager]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await tryAll(actor)).toEqual(Array(5).fill('forbidden: errors.forbidden'));
    }
    expect(await tryAll(world.outsider)).toEqual(Array(5).fill('not_found: errors.notFound'));
    (await tryAll(signedInAs(world.worker, world.manager))).forEach((result) => {
      expect(result).toMatch(/^signed_in_as/);
    });
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await tryAll(world.worker)).toEqual(Array(5).fill('invalid: errors.projects.archived'));
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    expect(await texts()).toEqual(['Pick the photos']);
    // In a done task, whoever works on the project still keeps its checklist.
    expect(await tryAll(world.worker)).toEqual([
      JSON.stringify({ changed: true }),
      JSON.stringify({ changed: true }),
      JSON.stringify({ changed: true }),
      JSON.stringify({ changed: true }),
      JSON.stringify({ changed: true }),
    ]);
    expect(await texts()).toEqual(['More']);
  });
});

describe('reading a checklist', () => {
  it('shows every reader the items in order, with who ticked them by name', async () => {
    const [first, second, third] = await add('Pick the photos', 'Ask for the copy', 'Check it');
    await tickChecklistItem(ctx, world.staff, { task: ref, item: first ?? '', checked: 'yes' });
    await tickChecklistItem(ctx, world.worker, { task: ref, item: third ?? '', checked: 'yes' });
    // A tick whose account is gone stays, by nobody's name.
    await db
      .update(taskChecklistItem)
      .set({ checkedBy: null })
      .where(eq(taskChecklistItem.id, third ?? ''));

    const { checklist } = await getTask(ctx, world.follower, ref);
    expect(checklist).toEqual([
      {
        id: first,
        text: 'Pick the photos',
        checkedAt: expect.any(Date),
        checkedBy: expect.objectContaining({ userId: null, staff: true, isViewer: false }),
      },
      { id: second, text: 'Ask for the copy', checkedAt: null, checkedBy: null },
      {
        id: third,
        text: 'Check it',
        checkedAt: expect.any(Date),
        checkedBy: expect.objectContaining({ userId: null, name: null }),
      },
    ]);
    expect(checklist[0]?.checkedBy?.name).toEqual(expect.any(String));
    // The staff see who it was, for the link to their page.
    const asStaff = await getTask(ctx, world.staff, ref);
    expect(asStaff.checklist[0]?.checkedBy).toMatchObject({
      userId: world.staff.id,
      isViewer: true,
    });
  });
});
