/**
 * @file Integration tests for a task's milestone (decision 0088): putting a
 * task in one of its project's milestones, moving it and taking it out, each
 * with an entry naming the milestone it left and the one it went to and its
 * last activity moving; the refusals (a page that's out of date, another
 * project's milestone or an unknown one, a closed one, also when it closes
 * at the same moment); who may change it; and what the task's page, the
 * Tasks table, the board and My tasks show of it, the table and the board
 * filtered by it, only ever the task's own project's milestone.
 */
import { randomUUID } from 'node:crypto';

import { and, asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { project, projectMilestone, task, taskEntry } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import {
  atTheSameMoment,
  fillRateLimitBucket,
  saveSettings,
  signedInAs,
  storeMilestone,
  storeProject,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { closeProjectMilestone, lockProjectForChange } from '../projects';
import { RATE_LIMITS } from '../rate-limit';
import { listTaskBoard } from './board';
import { getTask } from './detail';
import { listTasks } from './list';
import { setTaskMilestone } from './milestone';
import { listMyTasks } from './my-tasks';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
/** The project's first task, last active long ago. */
let taskId: string;
/** Its reference, e.g. `WEB-1`. */
let ref: string;
/** Two open milestones of the project. */
let beta: { id: string };
let launch: { id: string };

beforeEach(async () => {
  world = await storeTaskProject();
  const stored = await storeTask(db, world.project.id, { lastActivityAt: new Date(0) });
  taskId = stored.id;
  ref = `${world.key}-${stored.number}`;
  beta = await storeMilestone(db, world.project.id, { name: 'Beta', dueOn: '2027-02-01' });
  launch = await storeMilestone(db, world.project.id, { name: 'Launch', dueOn: '2027-03-01' });
});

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
 * The stored task.
 *
 * @param id - The task; the first one unless it's given.
 * @returns Its row.
 */
async function storedTask(id = taskId) {
  return firstRow(await db.select().from(task).where(eq(task.id, id)), 'the task');
}

/**
 * The task's milestone entries, oldest first.
 *
 * @returns Each as the milestone it went to and the one it left (`-` for none), and its author.
 */
async function milestoneEntries(): Promise<string[]> {
  const rows = await db
    .select({
      to: taskEntry.milestoneId,
      from: taskEntry.fromMilestoneId,
      authorId: taskEntry.authorId,
    })
    .from(taskEntry)
    .where(and(eq(taskEntry.taskId, taskId), eq(taskEntry.kind, 'milestone')))
    .orderBy(asc(taskEntry.id));
  const names = new Map([
    [beta.id, 'Beta'],
    [launch.id, 'Launch'],
  ]);
  return rows.map(
    ({ to, from, authorId }) =>
      `${from === null ? '-' : (names.get(from) ?? '?')} > ${to === null ? '-' : (names.get(to) ?? '?')} by ${authorId === world.worker.id ? 'worker' : authorId}`,
  );
}

/**
 * Puts the first task in a milestone, as the page sends it.
 *
 * @param actor - Who does it.
 * @param milestone - The milestone's ID, or `''` for none.
 * @param from - The milestone the page showed, or `''` for none.
 * @returns How it ended.
 */
const setMilestone = (actor: Actor, milestone: string, from = '') =>
  outcome(() => setTaskMilestone(ctx, actor, { task: ref, milestone, from }));

describe('setTaskMilestone', () => {
  it('puts a task in a milestone, moves it and takes it out, each with an entry naming both', async () => {
    expect(await setMilestone(world.worker, beta.id)).toBe('{"changed":true}');
    const first = await storedTask();
    expect(first.milestoneId).toBe(beta.id);
    expect(first.lastActivityAt.getTime()).toBeGreaterThan(0);

    expect(await setMilestone(world.worker, launch.id, beta.id)).toBe('{"changed":true}');
    expect(await setMilestone(world.worker, '', launch.id)).toBe('{"changed":true}');
    expect((await storedTask()).milestoneId).toBeNull();
    expect(await milestoneEntries()).toEqual([
      '- > Beta by worker',
      'Beta > Launch by worker',
      'Launch > - by worker',
    ]);
    const { lastActivityAt } = await storedTask();
    const [latest] = await db
      .select({ createdAt: taskEntry.createdAt })
      .from(taskEntry)
      .where(eq(taskEntry.taskId, taskId))
      .orderBy(asc(taskEntry.id))
      .offset(2);
    expect(lastActivityAt).toEqual(latest?.createdAt);

    // The milestone it's in already changes nothing, and leaves no entry.
    expect(await setMilestone(world.worker, '')).toBe('{"changed":false}');
    expect(await milestoneEntries()).toHaveLength(3);
  });

  it('refuses a change from a page that showed another milestone', async () => {
    await db.update(task).set({ milestoneId: beta.id }).where(eq(task.id, taskId));
    expect(await setMilestone(world.worker, launch.id, '')).toBe(
      'conflict: errors.tasks.milestones.changed',
    );
    expect(await setMilestone(world.worker, '', launch.id)).toBe(
      'conflict: errors.tasks.milestones.changed',
    );
    expect((await storedTask()).milestoneId).toBe(beta.id);
    expect(await milestoneEntries()).toEqual([]);
  });

  it('gives one answer for another project’s milestone, an unknown one and anything else', async () => {
    const other = await storeProject(db);
    const elsewhere = await storeMilestone(db, other.id, { name: 'Beta' });
    expect(await setMilestone(world.worker, elsewhere.id)).toBe(
      'invalid: errors.tasks.milestones.unknown',
    );
    expect(await setMilestone(world.worker, randomUUID())).toBe(
      'invalid: errors.tasks.milestones.unknown',
    );
    expect(await setMilestone(world.worker, 'beta')).toBe(
      'invalid: errors.tasks.milestones.unknown',
    );
    expect((await storedTask()).milestoneId).toBeNull();
  });

  it('puts no task in a closed milestone, and keeps one that’s in it already', async () => {
    await db
      .update(projectMilestone)
      .set({ closedAt: new Date() })
      .where(eq(projectMilestone.id, beta.id));
    await expect(
      setTaskMilestone(ctx, world.worker, { task: ref, milestone: beta.id, from: '' }),
    ).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.tasks.milestones.closed',
      values: { milestone: 'Beta' },
    });

    await db.update(task).set({ milestoneId: beta.id }).where(eq(task.id, taskId));
    expect(await setMilestone(world.worker, beta.id, beta.id)).toBe('{"changed":false}');
    // It can still be taken out, or moved to an open one.
    expect(await setMilestone(world.worker, launch.id, beta.id)).toBe('{"changed":true}');
    expect(await milestoneEntries()).toEqual(['Beta > Launch by worker']);
  });

  it('lets only whoever works on the project change it, and refuses an archived project and signing in as someone', async () => {
    expect(await setMilestone(world.staff, beta.id)).toBe('{"changed":true}');
    await db.update(task).set({ milestoneId: null }).where(eq(task.id, taskId));
    expect(await setMilestone(world.follower, beta.id)).toBe('forbidden: errors.forbidden');
    expect(await setMilestone(world.watcher, beta.id)).toBe('forbidden: errors.forbidden');
    expect(await setMilestone(world.finance, beta.id)).toBe('forbidden: errors.forbidden');
    expect(await setMilestone(world.manager, beta.id)).toBe('forbidden: errors.forbidden');
    expect(await setMilestone(world.otherStaff, beta.id)).toBe('not_found: errors.notFound');
    expect(await setMilestone(world.outsider, beta.id)).toBe('not_found: errors.notFound');
    expect(await setMilestone(signedInAs(world.worker, world.manager), beta.id)).toMatch(
      /^signed_in_as/,
    );
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await setMilestone(world.worker, beta.id)).toBe('invalid: errors.projects.archived');
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await fillRateLimitBucket(
      db,
      `task-change:user:${world.worker.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await setMilestone(world.worker, beta.id)).toBe('rate_limited: errors.tooManyAttempts');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await setMilestone(world.staff, beta.id)).toBe('not_found: errors.notFound');
    expect((await storedTask()).milestoneId).toBeNull();
  });

  it('takes turns with closing the milestone: closed first, it refuses the task', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // Closing it, as `closeProjectMilestone` does, holding the project's row.
        await lockProjectForChange(tx, world.manager, world.project.id, 'project:edit', {
          throughCompanies: true,
        });
        await tx
          .update(projectMilestone)
          .set({ closedAt: new Date() })
          .where(eq(projectMilestone.id, beta.id));
      },
      () => setTaskMilestone(ctx, world.worker, { task: ref, milestone: beta.id, from: '' }),
    );
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.tasks.milestones.closed' },
    });
    expect((await storedTask()).milestoneId).toBeNull();
    expect(await milestoneEntries()).toEqual([]);
  });

  it('takes turns with closing the milestone: the task in it first, it stays there', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // Putting the task in it, as `changeTask` does, holding the project's row `FOR SHARE`.
        await lockProjectForChange(tx, world.worker, world.project.id, 'project:work', {
          throughCompanies: true,
          projectLock: 'share',
        });
        await tx.select().from(task).where(eq(task.id, taskId)).for('no key update');
        await tx.update(task).set({ milestoneId: beta.id }).where(eq(task.id, taskId));
        await tx.insert(taskEntry).values({
          taskId,
          kind: 'milestone',
          authorId: world.worker.id,
          milestoneId: beta.id,
        });
      },
      () => closeProjectMilestone(ctx, world.manager, { project: world.key, milestone: beta.id }),
    );
    expect(second).toEqual({ status: 'fulfilled', value: { changed: true, name: 'Beta' } });
    expect((await storedTask()).milestoneId).toBe(beta.id);
    const [closed] = await db
      .select({ closedAt: projectMilestone.closedAt })
      .from(projectMilestone)
      .where(eq(projectMilestone.id, beta.id));
    expect(closed?.closedAt).not.toBeNull();
  });
});

describe('reading a task’s milestone', () => {
  it('shows it and the entries naming it to every reader, and the choices to whoever may change it', async () => {
    const done = await storeMilestone(db, world.project.id, {
      name: 'Alpha',
      closedAt: new Date(),
    });
    // Closed after the task went in it, so it stays there and is offered to it.
    await db.update(task).set({ milestoneId: done.id }).where(eq(task.id, taskId));
    await storeTaskEntry(db, taskId, {
      kind: 'milestone',
      body: null,
      authorId: world.worker.id,
      milestoneId: done.id,
      fromMilestoneId: beta.id,
    });

    const forWorker = await getTask(ctx, world.worker, ref);
    expect(forWorker.milestone).toEqual({
      id: done.id,
      name: 'Alpha',
      dueOn: null,
      closed: true,
    });
    expect(forWorker.history.entries[0]).toMatchObject({
      kind: 'milestone',
      milestone: { name: 'Alpha', closed: true },
      fromMilestone: { name: 'Beta', closed: false },
      label: null,
    });
    // The open ones by due date, and the closed one the task is in.
    expect(forWorker.choices?.milestones.map(({ name }) => name)).toEqual([
      'Beta',
      'Launch',
      'Alpha',
    ]);

    const forWatcher = await getTask(ctx, world.watcher, ref);
    expect(forWatcher.milestone?.name).toBe('Alpha');
    expect(forWatcher.history.entries[0]?.fromMilestone?.name).toBe('Beta');
    expect(forWatcher.choices).toBeNull();
    expect((await getTask(ctx, world.follower, ref)).choices).toBeNull();
    expect((await getTask(ctx, signedInAs(world.worker, world.manager), ref)).choices).toBeNull();
  });

  it('offers only the open milestones to a task in none, and nothing in an archived project', async () => {
    await db
      .update(projectMilestone)
      .set({ closedAt: new Date() })
      .where(eq(projectMilestone.id, launch.id));
    const forWorker = await getTask(ctx, world.worker, ref);
    expect(forWorker.milestone).toBeNull();
    expect(forWorker.choices?.milestones.map(({ name }) => name)).toEqual(['Beta']);
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect((await getTask(ctx, world.worker, ref)).choices).toBeNull();
  });

  it('never shows another project’s milestone, whatever a row says', async () => {
    const other = await storeProject(db);
    const elsewhere = await storeMilestone(db, other.id, { name: 'Elsewhere' });
    await db.update(task).set({ milestoneId: elsewhere.id }).where(eq(task.id, taskId));
    await storeTaskEntry(db, taskId, {
      kind: 'milestone',
      body: null,
      milestoneId: elsewhere.id,
    });
    const shown = await getTask(ctx, world.worker, ref);
    expect(shown.milestone).toBeNull();
    expect(shown.history.entries[0]).toMatchObject({ milestone: null, fromMilestone: null });
    const [listed] = (await listTasks(ctx, world.worker, world.key, { timeZone: 'UTC' })).items;
    expect(listed?.milestone).toBeNull();
  });
});

describe('the Milestone filter', () => {
  /** The tasks in Beta, in Launch and in none, by reference. */
  let refs: { inBeta: string; inLaunch: string; inNone: string };

  beforeEach(async () => {
    await db.update(task).set({ milestoneId: beta.id }).where(eq(task.id, taskId));
    const inLaunch = await storeTask(db, world.project.id, { milestoneId: launch.id });
    const inNone = await storeTask(db, world.project.id);
    refs = {
      inBeta: ref,
      inLaunch: `${world.key}-${inLaunch.number}`,
      inNone: `${world.key}-${inNone.number}`,
    };
  });

  /**
   * The references the Tasks table lists, filtered by a milestone.
   *
   * @param milestone - The filter.
   * @returns The references, sorted.
   */
  const listed = async (milestone: string | null) =>
    (await listTasks(ctx, world.watcher, world.key, { timeZone: 'UTC', milestone })).items
      .map(({ reference }) => reference)
      .sort();

  it('lists the tasks in a milestone, open or closed, or in none, each with its milestone', async () => {
    expect(await listed(beta.id)).toEqual([refs.inBeta]);
    expect(await listed('none')).toEqual([refs.inNone]);
    await db
      .update(projectMilestone)
      .set({ closedAt: new Date() })
      .where(eq(projectMilestone.id, launch.id));
    expect(await listed(launch.id)).toEqual([refs.inLaunch]);

    const { items } = await listTasks(ctx, world.watcher, world.key, {
      timeZone: 'UTC',
      sort: 'created',
      dir: 'asc',
    });
    expect(items.map(({ milestone }) => milestone && [milestone.name, milestone.closed])).toEqual([
      ['Beta', false],
      ['Launch', true],
      null,
    ]);
  });

  it('is no filter for another project’s milestone or anything else', async () => {
    const other = await storeProject(db);
    const elsewhere = await storeMilestone(db, other.id);
    const every = [refs.inBeta, refs.inLaunch, refs.inNone].sort();
    expect(await listed(elsewhere.id)).toEqual(every);
    expect(await listed(randomUUID())).toEqual(every);
    expect(await listed('beta')).toEqual(every);
    expect(await listed(null)).toEqual(every);
  });

  it('narrows the board alike, its cards with their milestones', async () => {
    const board = await listTaskBoard(ctx, world.watcher, world.key, {
      timeZone: 'UTC',
      milestone: launch.id,
    });
    const cards = board.lanes.flatMap(({ items }) => items);
    expect(cards.map(({ reference, milestone }) => [reference, milestone?.name])).toEqual([
      [refs.inLaunch, 'Launch'],
    ]);
  });

  it('shows each task’s milestone in My tasks too', async () => {
    await storeTaskParticipant(db, taskId, world.worker.id, 'assignee');
    const { items } = await listMyTasks(ctx, world.worker, { timeZone: 'UTC' });
    expect(items.map(({ reference, milestone }) => [reference, milestone?.name])).toEqual([
      [refs.inBeta, 'Beta'],
    ]);
  });
});
