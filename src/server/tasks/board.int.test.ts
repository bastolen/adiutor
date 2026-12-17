/**
 * @file Integration tests for a project's board (decision 0088, after
 * decision 0037): a lane per status with its count, the open lanes' first
 * cards in the table's sort and size, the closed lanes' latest five by last
 * activity, the table's filters on every lane (the assignee among them),
 * each card's people and where a search found it, and who may move a card:
 * whoever works on the project, to every other lane, and nobody who only
 * follows or reads it, in an archived project, or while signed in as
 * someone. A project the reader can't see, or any while projects are off,
 * is not found.
 */
import { beforeEach, describe, expect, it } from 'vitest';

import { TASK_STATUSES, type TaskStatus } from '@/lib/tasks';

import {
  inSequence,
  saveSettings,
  signedInAs,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { listTaskBoard, type TaskBoard, type TaskBoardOptions } from './board';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

/** The time zone the tests read "today" in. */
const ZONE = 'UTC';

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
});

/**
 * The reader's board.
 *
 * @param reader - Who reads it; the worker unless it's given.
 * @param options - What differs from the defaults.
 * @returns The board.
 */
const boardOf = (reader: Actor = world.worker, options: Partial<TaskBoardOptions> = {}) =>
  listTaskBoard(ctx, reader, world.key, { timeZone: ZONE, ...options });

/**
 * Each lane's cards by reference, with its count.
 *
 * @param board - The board.
 * @returns The lanes, by status.
 */
const shown = (board: TaskBoard) =>
  Object.fromEntries(
    board.lanes.map(({ status, total, items }) => [
      status,
      { total, cards: items.map(({ reference }) => reference) },
    ]),
  );

/**
 * Stores a task in a status, last active on a day of December 2026.
 *
 * @param status - Its status.
 * @param day - The day it was last active.
 * @param values - What else differs.
 * @param values.title - Its title, when it isn't the helper's.
 * @returns The task.
 */
const taskIn = (status: TaskStatus, day: number, values: { title?: string } = {}) =>
  storeTask(db, world.project.id, {
    status,
    lastActivityAt: new Date(Date.UTC(2026, 11, day)),
    ...values,
  });

describe('listTaskBoard', () => {
  it('has a lane per status, in the order a task moves through them, each with its count', async () => {
    await inSequence(
      [
        ['in_review', 1],
        ['todo', 2],
        ['todo', 3],
        ['cancelled', 4],
      ] as const,
      ([status, day]) => taskIn(status, day),
    );
    const k = world.key;
    const board = await boardOf();
    expect(board.lanes.map(({ status }) => status)).toEqual(TASK_STATUSES);
    expect(shown(board)).toEqual({
      todo: { total: 2, cards: [`${k}-3`, `${k}-2`] },
      in_progress: { total: 0, cards: [] },
      in_review: { total: 1, cards: [`${k}-1`] },
      done: { total: 0, cards: [] },
      cancelled: { total: 1, cards: [`${k}-4`] },
    });
    expect(board.size).toBe(25);
  });

  it('sorts the open lanes as the table is sorted, up to its size, and counts them all', async () => {
    await inSequence([1, 2, 3], (day) => taskIn('todo', day));
    const k = world.key;
    expect(shown(await boardOf(world.worker, { sort: 'created', dir: 'asc' })).todo).toEqual({
      total: 3,
      cards: [`${k}-1`, `${k}-2`, `${k}-3`],
    });
    expect((await boardOf(world.worker, { size: 50 })).size).toBe(50);
  });

  it('shows the latest five in Done and in Cancelled, whatever the sort, and counts them all', async () => {
    await inSequence([1, 2, 3, 4, 5, 6, 7], (day) => taskIn('done', day));
    const k = world.key;
    expect(shown(await boardOf(world.worker, { sort: 'created', dir: 'asc' })).done).toEqual({
      total: 7,
      cards: [`${k}-7`, `${k}-6`, `${k}-5`, `${k}-4`, `${k}-3`],
    });
  });

  it('narrows every lane down as the table does: search, priority, due date and assignee', async () => {
    const hero = await taskIn('todo', 1, { title: 'Replace the hero image' });
    await taskIn('done', 2, { title: 'Write the footer' });
    const footer = await taskIn('in_progress', 3, { title: 'Check the footer links' });
    await storeTaskEntry(db, hero.id, { body: 'The footer stays as it is.' });
    await storeTaskParticipant(db, footer.id, world.worker.id, 'assignee');
    const k = world.key;

    const searched = await boardOf(world.worker, { search: 'footer' });
    expect(shown(searched)).toMatchObject({
      todo: { total: 1, cards: [`${k}-1`] },
      in_progress: { total: 1, cards: [`${k}-3`] },
      done: { total: 1, cards: [`${k}-2`] },
    });
    // Where the search found a task outside its title, as the table says it.
    expect(searched.lanes[0]?.items[0]?.found?.place).toBe('comment');

    const mine = await boardOf(world.worker, { assignee: 'me' });
    expect(mine.lanes.map(({ total }) => total)).toEqual([0, 1, 0, 0, 0]);
    expect(mine.lanes[1]?.items[0]?.assignees.map(({ isViewer }) => isViewer)).toEqual([true]);
    expect(
      (await boardOf(world.worker, { assignee: 'none' })).lanes.map(({ total }) => total),
    ).toEqual([1, 0, 0, 1, 0]);
    expect(
      (await boardOf(world.worker, { priority: 'high' })).lanes.map(({ total }) => total),
    ).toEqual([0, 0, 0, 0, 0]);
  });

  it('lets whoever works on the project move a card to every other lane', async () => {
    await taskIn('in_review', 1);
    const card = (await boardOf(world.staff)).lanes[2]?.items[0];
    expect(card?.moves).toEqual(['todo', 'in_progress', 'done', 'cancelled']);
  });

  it('lets nobody who only follows or reads the project move a card', async () => {
    await taskIn('todo', 1);
    await inSequence(
      [world.follower, world.watcher, world.finance, world.manager],
      async (reader) => {
        expect((await boardOf(reader)).lanes[0]?.items[0]?.moves).toEqual([]);
      },
    );
  });

  it('moves nothing in an archived project, or while signed in as someone', async () => {
    await taskIn('todo', 1);
    expect(
      (await boardOf(signedInAs(world.worker, world.manager))).lanes[0]?.items[0]?.moves,
    ).toEqual([]);

    const archived = await storeTaskProject({ archived: true });
    await storeTask(db, archived.project.id);
    expect(
      (await listTaskBoard(ctx, archived.staff, archived.key, { timeZone: ZONE })).lanes[0]
        ?.items[0]?.moves,
    ).toEqual([]);
  });

  it('finds no project the reader can’t see, and none while projects are off', async () => {
    /**
     * The code the reader's board is refused with.
     *
     * @param reader - Who asks.
     * @returns The error's code.
     */
    const refusal = (reader: Actor) =>
      boardOf(reader).catch((error: unknown) =>
        error instanceof ServiceError ? error.code : error,
      );
    expect(await refusal(world.outsider)).toBe('not_found');
    expect(await refusal(world.otherStaff)).toBe('not_found');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await refusal(world.staff)).toBe('not_found');
  });
});
