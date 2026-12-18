/**
 * @file Integration tests for changing a task's status and details
 * (decision 0088): each change leaves its entry in the history and moves the
 * last activity, an unchanged value leaves nothing, a change made from what
 * someone else changed meanwhile is refused, and only whoever works on the
 * project may change a task.
 */
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { task, taskEntry } from '@/db/schema';

import { fillRateLimitBucket, storeTask } from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { RATE_LIMITS } from '../rate-limit';
import { changeTaskStatus, type TaskDetails, updateTaskDetails } from './status';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  const first = await storeTask(db, world.project.id, {
    lastActivityAt: new Date('2026-12-01T09:00:00Z'),
  });
  ref = `${world.key}-1`;
  taskId = first.id;
});

/**
 * Reads the task's history, oldest first, without who made each change.
 *
 * @returns The entries' kinds and values.
 */
async function history() {
  return db
    .select({ kind: taskEntry.kind, from: taskEntry.fromValue, to: taskEntry.toValue })
    .from(taskEntry)
    .where(eq(taskEntry.taskId, taskId))
    .orderBy(asc(taskEntry.id));
}

/**
 * Reads the task as it's stored.
 *
 * @returns Its row.
 */
async function stored() {
  const [row] = await db.select().from(task).where(eq(task.id, taskId));
  return row;
}

/**
 * How a change ends.
 *
 * @param run - The change.
 * @returns `done`, or the service error's code and message.
 */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'done';
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

/** The details the task starts with. */
const STARTING: TaskDetails = { title: 'Replace the hero image', priority: 'normal', due: '' };

describe('changeTaskStatus', () => {
  it('moves the task to any status, with an entry and its last activity', async () => {
    expect(
      await changeTaskStatus(ctx, world.worker, { task: ref, from: 'todo', to: 'done' }),
    ).toEqual({ changed: true });
    expect(
      await changeTaskStatus(ctx, world.staff, { task: ref, from: 'done', to: 'in_progress' }),
    ).toEqual({ changed: true });
    expect(await history()).toEqual([
      { kind: 'status', from: 'todo', to: 'done' },
      { kind: 'status', from: 'done', to: 'in_progress' },
    ]);
    const after = await stored();
    expect(after?.status).toBe('in_progress');
    expect(after?.lastActivityAt.getTime()).toBeGreaterThan(Date.parse('2026-12-02'));
    const [last] = await db
      .select({ createdAt: taskEntry.createdAt, authorId: taskEntry.authorId })
      .from(taskEntry)
      .where(eq(taskEntry.taskId, taskId))
      .orderBy(asc(taskEntry.id))
      .offset(1);
    expect(last).toEqual({ createdAt: after?.lastActivityAt, authorId: world.staff.id });
  });

  it('leaves nothing for the status it already has', async () => {
    expect(
      await changeTaskStatus(ctx, world.worker, { task: ref, from: 'todo', to: 'todo' }),
    ).toEqual({ changed: false });
    expect(await history()).toEqual([]);
    expect((await stored())?.lastActivityAt).toEqual(new Date('2026-12-01T09:00:00Z'));
  });

  it('refuses a change made from a status that changed meanwhile', async () => {
    await changeTaskStatus(ctx, world.staff, { task: ref, from: 'todo', to: 'in_review' });
    expect(
      await outcome(() =>
        changeTaskStatus(ctx, world.worker, { task: ref, from: 'todo', to: 'done' }),
      ),
    ).toBe('conflict: errors.tasks.changed');
    expect((await stored())?.status).toBe('in_review');
  });

  it('lets only whoever works on the project change it', async () => {
    /**
     * Someone's move of the task to In progress.
     *
     * @param actor - Who moves it.
     * @returns The move, to run.
     */
    const move = (actor: Actor) => () =>
      changeTaskStatus(ctx, actor, { task: ref, from: 'todo', to: 'in_progress' });
    expect(await outcome(move(world.follower))).toBe('forbidden: errors.forbidden');
    expect(await outcome(move(world.watcher))).toBe('forbidden: errors.forbidden');
    expect(await outcome(move(world.finance))).toBe('forbidden: errors.forbidden');
    expect(await outcome(move(world.outsider))).toBe('not_found: errors.notFound');
    await expect(
      changeTaskStatus(ctx, world.worker, { task: ref, from: 'todo', to: 'later' }),
    ).rejects.toBeInstanceOf(ZodError);
    await fillRateLimitBucket(
      db,
      `task-change:user:${world.worker.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await outcome(move(world.worker))).toBe('rate_limited: errors.tooManyAttempts');
    expect(await history()).toEqual([]);
  });
});

describe('updateTaskDetails', () => {
  it('leaves an entry for each detail that changed, and none for the others', async () => {
    expect(
      await updateTaskDetails(ctx, world.worker, {
        task: ref,
        was: STARTING,
        title: 'Replace the hero image',
        priority: 'high',
        due: '2026-12-18',
      }),
    ).toEqual({ changed: true });
    expect(
      await updateTaskDetails(ctx, world.staff, {
        task: ref,
        was: { ...STARTING, priority: 'high', due: '2026-12-18' },
        title: 'Replace the hero video',
        priority: 'high',
        due: '',
      }),
    ).toEqual({ changed: true });
    expect(await history()).toEqual([
      { kind: 'priority', from: 'normal', to: 'high' },
      { kind: 'due', from: null, to: '2026-12-18' },
      { kind: 'title', from: 'Replace the hero image', to: 'Replace the hero video' },
      { kind: 'due', from: '2026-12-18', to: null },
    ]);
    expect(await stored()).toMatchObject({
      title: 'Replace the hero video',
      priority: 'high',
      dueOn: null,
    });
  });

  it('changes nothing when nothing changed, and refuses details that changed meanwhile', async () => {
    expect(
      await updateTaskDetails(ctx, world.worker, { task: ref, was: STARTING, ...STARTING }),
    ).toEqual({ changed: false });
    await updateTaskDetails(ctx, world.staff, {
      task: ref,
      was: STARTING,
      ...STARTING,
      due: '2026-12-20',
    });
    expect(
      await outcome(() =>
        updateTaskDetails(ctx, world.worker, {
          task: ref,
          was: STARTING,
          ...STARTING,
          priority: 'low',
        }),
      ),
    ).toBe('conflict: errors.tasks.changed');
    expect(await history()).toEqual([{ kind: 'due', from: null, to: '2026-12-20' }]);
  });

  it('refuses whoever only follows the project, and invalid details', async () => {
    expect(
      await outcome(() =>
        updateTaskDetails(ctx, world.follower, {
          task: ref,
          was: STARTING,
          ...STARTING,
          priority: 'low',
        }),
      ),
    ).toBe('forbidden: errors.forbidden');
    await expect(
      updateTaskDetails(ctx, world.worker, { task: ref, was: STARTING, ...STARTING, title: '' }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      updateTaskDetails(ctx, world.worker, {
        task: ref,
        was: STARTING,
        ...STARTING,
        due: '18-12-2026',
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('sets, changes and takes off the estimate from the one shown, and keeps it when left out', async () => {
    /**
     * Changes the details as the worker, with an estimate.
     *
     * @param hours - The whole hours, as typed.
     * @param minutes - The minutes, as typed.
     * @param was - The estimate the dialog started from.
     * @returns What it returned as JSON, or the service error's code and message.
     */
    const estimate = async (hours: string, minutes: string, was: string) => {
      try {
        return JSON.stringify(
          await updateTaskDetails(ctx, world.worker, {
            task: ref,
            was: STARTING,
            ...STARTING,
            estimate: { hours, minutes, was },
          }),
        );
      } catch (error) {
        if (error instanceof ServiceError) {
          return `${error.code}: ${error.key}`;
        }
        throw error;
      }
    };
    expect(await estimate('', '', '')).toBe(JSON.stringify({ changed: false }));
    expect(await estimate('8', '', '')).toBe(JSON.stringify({ changed: true }));
    expect((await stored())?.estimateMinutes).toBe(480);
    // From an estimate that isn't the task's anymore, or was never one, it's refused.
    expect(await estimate('6', '30', '')).toBe('conflict: errors.tasks.changed');
    expect(await estimate('6', '30', '1.5')).toBe('conflict: errors.tasks.changed');
    expect(await estimate('6', '30', '480')).toBe(JSON.stringify({ changed: true }));
    // Left out, the estimate stays as it is, whatever else changes.
    await updateTaskDetails(ctx, world.worker, {
      task: ref,
      was: STARTING,
      ...STARTING,
      priority: 'high',
    });
    await updateTaskDetails(ctx, world.worker, {
      task: ref,
      was: { ...STARTING, priority: 'high' },
      ...STARTING,
    });
    expect((await stored())?.estimateMinutes).toBe(390);
    for (const [hours, minutes] of [
      ['0', '0'],
      ['1000', ''],
      ['999', '1'],
      ['', '60'],
      ['-1', ''],
    ]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await estimate(hours ?? '', minutes ?? '', '390')).toBe(
        'invalid: errors.tasks.estimate',
      );
    }
    expect(await estimate('999', '0', '390')).toBe(JSON.stringify({ changed: true }));
    expect(await estimate('', '', String(999 * 60))).toBe(JSON.stringify({ changed: true }));
    expect((await stored())?.estimateMinutes).toBeNull();
    expect((await history()).filter(({ kind }) => kind === 'estimate')).toEqual([
      { kind: 'estimate', from: null, to: '480' },
      { kind: 'estimate', from: '480', to: '390' },
      { kind: 'estimate', from: '390', to: String(999 * 60) },
      { kind: 'estimate', from: String(999 * 60), to: null },
    ]);
  });
});
