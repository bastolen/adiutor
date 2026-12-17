/**
 * @file Integration tests for subtasks (decision 0088): putting a task of
 * the project under another by its number and taking it off, with an entry
 * on both tasks; creating a new subtask, with an entry on its parent only;
 * the refusals (itself, another project, one level deep, a subtask of
 * another task, a task with subtasks, the limit), also when two changes to
 * a pair come at the same moment; who may make them; and what the task's
 * page and the lists show of a parent and its subtasks, only within the
 * project.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, task, taskEntry } from '@/db/schema';
import { MAX_SUBTASKS } from '@/lib/input-rules';

import {
  atTheSameMoment,
  fillRateLimitBucket,
  saveSettings,
  signedInAs,
  storeProject,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { RATE_LIMITS } from '../rate-limit';
import { createTask, type NewTask } from './create';
import { getTask } from './detail';
import { listTasks } from './list';
import { listMyTasks } from './my-tasks';
import { addSubtask, removeSubtask, taskForNewSubtask } from './subtasks';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
/** The project's first three tasks: 1, 2 and 3. */
let ids: [string, string, string];

beforeEach(async () => {
  world = await storeTaskProject();
  const rows = [];
  for (const title of ['Relaunch the website', 'Replace the hero image', 'Write the copy']) {
    // eslint-disable-next-line no-await-in-loop -- Numbered in order.
    rows.push(await storeTask(db, world.project.id, { title, lastActivityAt: new Date(0) }));
  }
  const [first, second, third] = rows;
  if (!first || !second || !third) {
    throw new Error('The tasks were not stored.');
  }
  ids = [first.id, second.id, third.id];
});

/**
 * A task of the world's project by its number.
 *
 * @param number - Its number.
 * @returns Its reference, e.g. `WEB-2`.
 */
const ref = (number: number) => `${world.key}-${number}`;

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
 * Reads the relation entries of the project's tasks, oldest first.
 *
 * @returns Each entry as "task kind to other-task", by the tasks' numbers.
 */
async function relationEntries(): Promise<string[]> {
  const rows = await db
    .select({
      taskId: taskEntry.taskId,
      kind: taskEntry.kind,
      to: taskEntry.toValue,
      from: taskEntry.fromValue,
      otherTaskId: taskEntry.otherTaskId,
      authorId: taskEntry.authorId,
    })
    .from(taskEntry)
    .innerJoin(task, eq(task.id, taskEntry.taskId))
    .where(
      and(eq(task.projectId, world.project.id), inArray(taskEntry.kind, ['subtasks', 'parent'])),
    )
    .orderBy(asc(taskEntry.id));
  const numbers = new Map(
    (
      await db
        .select({ id: task.id, number: task.number })
        .from(task)
        .where(eq(task.projectId, world.project.id))
    ).map(({ id, number }) => [id, number]),
  );
  return rows.map(
    (row) =>
      `${numbers.get(row.taskId)} ${row.kind} ${row.to ?? ''} ${numbers.get(row.otherTaskId ?? '') ?? '?'}${row.from === null ? '' : ' from?'}`,
  );
}

/**
 * Reads a task's parent and last activity as stored.
 *
 * @param id - The task.
 * @returns Its parent's ID and when it was last active.
 */
async function stored(id: string) {
  const [row] = await db
    .select({ parentId: task.parentId, lastActivityAt: task.lastActivityAt })
    .from(task)
    .where(eq(task.id, id));
  return row;
}

/**
 * A new task's form in the world's project.
 *
 * @param parent - The parent, as the form's address names it.
 * @returns The form.
 */
function form(parent: string): NewTask {
  return {
    project: world.key,
    title: 'Pick the photos',
    description: '',
    priority: 'normal',
    due: '',
    parent,
  };
}

describe('addSubtask', () => {
  it('puts a task under another by its number, with an entry on each', async () => {
    expect(await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' })).toEqual({
      changed: true,
      subtask: ref(2),
    });
    expect(await addSubtask(ctx, world.staff, { task: ref(1), subtask: `#3` })).toEqual({
      changed: true,
      subtask: ref(3),
    });
    expect((await stored(ids[1]))?.parentId).toBe(ids[0]);
    expect((await stored(ids[2]))?.parentId).toBe(ids[0]);
    expect(await relationEntries()).toEqual([
      '1 subtasks added 2',
      '2 parent added 1',
      '1 subtasks added 3',
      '3 parent added 1',
    ]);
    const [parentEntry] = await db
      .select({ authorId: taskEntry.authorId, createdAt: taskEntry.createdAt })
      .from(taskEntry)
      .where(and(eq(taskEntry.taskId, ids[1]), eq(taskEntry.kind, 'parent')));
    expect(parentEntry?.authorId).toBe(world.worker.id);
    expect((await stored(ids[1]))?.lastActivityAt).toEqual(parentEntry?.createdAt);
    expect((await stored(ids[0]))?.lastActivityAt.getTime()).toBeGreaterThan(0);
  });

  it('reads the number with the project’s key in any case, and changes nothing the second time', async () => {
    const typed = `${world.key.toLowerCase()}-2`;
    expect(await addSubtask(ctx, world.worker, { task: ref(1), subtask: typed })).toEqual({
      changed: true,
      subtask: ref(2),
    });
    expect(await addSubtask(ctx, world.worker, { task: ref(1), subtask: ` ${ref(2)} ` })).toEqual({
      changed: false,
      subtask: ref(2),
    });
    expect(await relationEntries()).toHaveLength(2);
  });

  it('refuses the task itself, another project, an unknown number and nothing typed', async () => {
    /**
     * Adding what was typed to task 1.
     *
     * @param typed - What was typed.
     * @returns How it ended.
     */
    const add = (typed: string) =>
      outcome(() => addSubtask(ctx, world.worker, { task: ref(1), subtask: typed }));
    const other = await storeProject(db, {});
    await storeTask(db, other.id);
    expect(await add('1')).toBe('invalid: errors.tasks.subtasks.self');
    expect(await add(`${other.key}-1`)).toBe('invalid: errors.tasks.subtasks.otherProject');
    expect(await add('ZZZZ-1')).toBe('invalid: errors.tasks.subtasks.otherProject');
    expect(await add('99')).toBe('invalid: errors.tasks.subtasks.unknown');
    expect(await add('the second one')).toBe('invalid: errors.tasks.subtasks.unknown');
    await expect(
      addSubtask(ctx, world.worker, { task: ref(1), subtask: ' ' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(await relationEntries()).toEqual([]);
  });

  it('keeps subtasks one level deep, and moves nothing without being seen', async () => {
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    // A subtask takes no subtasks, and a task with subtasks becomes none.
    expect(await outcome(() => addSubtask(ctx, world.worker, { task: ref(2), subtask: '3' }))).toBe(
      'invalid: errors.tasks.subtasks.parentIsSubtask',
    );
    expect(await outcome(() => addSubtask(ctx, world.worker, { task: ref(3), subtask: '1' }))).toBe(
      'invalid: errors.tasks.subtasks.hasSubtasks',
    );
    // A subtask of another task is taken off there first.
    try {
      await addSubtask(ctx, world.worker, { task: ref(3), subtask: '2' });
      expect.unreachable('A subtask of another task was moved.');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'invalid',
        key: 'errors.tasks.subtasks.alreadySubtask',
        values: { task: ref(2), parent: ref(1) },
      });
    }
    expect((await stored(ids[1]))?.parentId).toBe(ids[0]);
    expect(await relationEntries()).toHaveLength(2);
  });

  it(`refuses a task with ${MAX_SUBTASKS} subtasks another`, async () => {
    for (let n = 0; n < MAX_SUBTASKS; n += 1) {
      // eslint-disable-next-line no-await-in-loop -- Numbered in order.
      await storeTask(db, world.project.id, { parentId: ids[0] });
    }
    expect(await outcome(() => addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' }))).toBe(
      'invalid: errors.tasks.subtasks.full',
    );
    await expect(createTask(ctx, world.worker, form(ref(1)))).rejects.toMatchObject({
      key: 'errors.tasks.subtasks.full',
      values: { maximum: MAX_SUBTASKS },
    });
  });

  it('lets two changes to a pair take turns, so neither becomes the other’s subtask both ways', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // Task 2 taking task 1, holding both rows until the other change waits for them.
        await tx
          .select({ id: task.id })
          .from(task)
          .where(inArray(task.id, [ids[0], ids[1]]))
          .orderBy(asc(task.id))
          .for('no key update');
        await tx.update(task).set({ parentId: ids[1] }).where(eq(task.id, ids[0]));
      },
      () => addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' }),
    );
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.tasks.subtasks.parentIsSubtask' },
    });
    expect((await stored(ids[1]))?.parentId).toBeNull();
  });

  it('lets only whoever works on the project add one, and refuses an archived project and signing in as someone', async () => {
    /**
     * Someone's adding of task 2 to task 1.
     *
     * @param actor - Who adds it.
     * @returns How it ended.
     */
    const add = (actor: Actor) =>
      outcome(() => addSubtask(ctx, actor, { task: ref(1), subtask: '2' }));
    expect(await add(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await add(world.watcher)).toBe('forbidden: errors.forbidden');
    expect(await add(world.finance)).toBe('forbidden: errors.forbidden');
    expect(await add(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await add(world.otherStaff)).toBe('not_found: errors.notFound');
    expect(await add(world.outsider)).toBe('not_found: errors.notFound');
    expect(await add(signedInAs(world.worker, world.manager))).toMatch(/^signed_in_as/);
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await add(world.worker)).toBe('invalid: errors.projects.archived');
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await fillRateLimitBucket(
      db,
      `task-change:user:${world.worker.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await add(world.worker)).toBe('rate_limited: errors.tooManyAttempts');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await add(world.staff)).toBe('not_found: errors.notFound');
    expect(await relationEntries()).toEqual([]);
  });
});

describe('removeSubtask', () => {
  it('takes a subtask off its parent, with an entry on each, and changes nothing the second time', async () => {
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    expect(await removeSubtask(ctx, world.staff, { task: ref(1), subtask: ref(2) })).toEqual({
      changed: true,
      subtask: ref(2),
    });
    expect((await stored(ids[1]))?.parentId).toBeNull();
    expect(await removeSubtask(ctx, world.staff, { task: ref(1), subtask: ref(2) })).toEqual({
      changed: false,
      subtask: ref(2),
    });
    // Task 3 was never one of task 1's.
    expect(await removeSubtask(ctx, world.staff, { task: ref(1), subtask: ref(3) })).toEqual({
      changed: false,
      subtask: ref(3),
    });
    expect(await relationEntries()).toEqual([
      '1 subtasks added 2',
      '2 parent added 1',
      '1 subtasks removed 2',
      '2 parent removed 1',
    ]);
  });

  it('finds no subtask of another project or number, and lets only whoever works on the project remove one', async () => {
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    const other = await storeProject(db, {});
    await storeTask(db, other.id);
    /**
     * Someone's removal of a subtask from task 1.
     *
     * @param actor - Who removes it.
     * @param subtask - The subtask, as the page names it.
     * @returns How it ended.
     */
    const remove = (actor: Actor, subtask = ref(2)) =>
      outcome(() => removeSubtask(ctx, actor, { task: ref(1), subtask }));
    expect(await remove(world.worker, `${other.key}-1`)).toBe('not_found: errors.notFound');
    expect(await remove(world.worker, ref(99))).toBe('not_found: errors.notFound');
    expect(await remove(world.worker, '2')).toBe('not_found: errors.notFound');
    expect(await remove(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await remove(world.outsider)).toBe('not_found: errors.notFound');
    expect(await remove(signedInAs(world.worker, world.manager))).toMatch(/^signed_in_as/);
    expect((await stored(ids[1]))?.parentId).toBe(ids[0]);
  });
});

describe('createTask with a parent', () => {
  it('creates a subtask, with an entry on its parent only', async () => {
    expect(await createTask(ctx, world.worker, form(ref(1)))).toEqual({
      reference: ref(4),
    });
    const [created] = await db
      .select({ id: task.id, parentId: task.parentId })
      .from(task)
      .where(and(eq(task.projectId, world.project.id), eq(task.number, 4)));
    expect(created?.parentId).toBe(ids[0]);
    expect(await relationEntries()).toEqual(['1 subtasks added 4']);
  });

  it('refuses a parent that’s a subtask, of another project or unknown', async () => {
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    const other = await storeProject(db, {});
    await storeTask(db, other.id);
    /**
     * Creating a task under a parent.
     *
     * @param parent - The parent, as the form's address names it.
     * @returns How it ended.
     */
    const create = (parent: string) => outcome(() => createTask(ctx, world.worker, form(parent)));
    expect(await create(ref(2))).toBe('invalid: errors.tasks.subtasks.parentIsSubtask');
    expect(await create(`${other.key}-1`)).toBe('not_found: errors.notFound');
    expect(await create(ref(99))).toBe('not_found: errors.notFound');
    expect(await create('the first one')).toBe('not_found: errors.notFound');
    const [counted] = await db
      .select({ lastNumber: project.lastNumber })
      .from(project)
      .where(eq(project.id, world.project.id));
    expect(counted?.lastNumber).toBe(3);
  });
});

describe('taskForNewSubtask', () => {
  it('names the parent for whoever may add a subtask to it, and nothing otherwise', async () => {
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    const other = await storeTaskProject();
    await storeTask(db, other.project.id);
    expect(await taskForNewSubtask(ctx, world.worker, world.key, ref(1))).toEqual({
      reference: ref(1),
      title: 'Relaunch the website',
    });
    expect(await taskForNewSubtask(ctx, world.worker, world.key, ref(2))).toBeNull();
    expect(await taskForNewSubtask(ctx, world.follower, world.key, ref(1))).toBeNull();
    expect(await taskForNewSubtask(ctx, world.outsider, world.key, ref(1))).toBeNull();
    expect(await taskForNewSubtask(ctx, world.staff, world.key, `${other.key}-1`)).toBeNull();
    expect(await taskForNewSubtask(ctx, world.worker, world.key, 'nonsense')).toBeNull();
  });
});

describe('reading subtasks', () => {
  it('shows a parent’s subtasks and a subtask’s parent, with the entries naming them', async () => {
    await storeTaskParticipant(db, ids[1], world.staff.id, 'assignee');
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    await db.update(task).set({ status: 'done', dueOn: '2026-12-20' }).where(eq(task.id, ids[1]));
    await createTask(ctx, world.worker, form(ref(1)));

    const parent = await getTask(ctx, world.follower, ref(1));
    expect(parent.parent).toBeNull();
    expect(parent.subtasks).toEqual([
      {
        reference: ref(2),
        title: 'Replace the hero image',
        status: 'done',
        priority: 'normal',
        dueOn: '2026-12-20',
        assignees: [expect.objectContaining({ name: expect.any(String), userId: null })],
      },
      {
        reference: ref(4),
        title: 'Pick the photos',
        status: 'todo',
        priority: 'normal',
        dueOn: null,
        assignees: [],
      },
    ]);
    expect(
      parent.history.entries.map(({ kind, to, otherTask }) => [kind, to, otherTask?.reference]),
    ).toEqual([
      ['subtasks', 'added', ref(4)],
      ['subtasks', 'added', ref(2)],
    ]);
    const child = await getTask(ctx, world.follower, ref(2));
    expect(child.parent).toEqual({ reference: ref(1), title: 'Relaunch the website' });
    expect(child.subtasks).toEqual([]);
    expect(child.history.entries.map(({ kind, otherTask }) => [kind, otherTask])).toEqual([
      ['parent', { reference: ref(1), title: 'Relaunch the website' }],
    ]);
  });

  it('never shows a task of another project as a parent, a subtask or in an entry', async () => {
    const other = await storeTaskProject();
    const elsewhere = await storeTask(db, other.project.id, { parentId: ids[0] });
    await db.update(task).set({ parentId: elsewhere.id }).where(eq(task.id, ids[2]));
    await storeTaskEntry(db, ids[0], {
      kind: 'subtasks',
      body: null,
      toValue: 'added',
      otherTaskId: elsewhere.id,
    });
    const first = await getTask(ctx, world.worker, ref(1));
    expect(first.subtasks).toEqual([]);
    expect(first.history.entries.map(({ otherTask }) => otherTask)).toEqual([null]);
    expect((await getTask(ctx, world.worker, ref(3))).parent).toBeNull();
    const page = await listTasks(ctx, world.worker, world.key, { timeZone: 'UTC' });
    expect(page.items.map(({ parent }) => parent)).toEqual([null, null, null]);
  });

  it('names a subtask’s parent in the Tasks table and My tasks', async () => {
    await addSubtask(ctx, world.worker, { task: ref(1), subtask: '2' });
    await storeTaskParticipant(db, ids[1], world.worker.id, 'assignee');
    const page = await listTasks(ctx, world.worker, world.key, {
      timeZone: 'UTC',
      sort: 'created',
      dir: 'asc',
    });
    expect(page.items.map(({ reference, parent }) => [reference, parent])).toEqual([
      [ref(1), null],
      [ref(2), ref(1)],
      [ref(3), null],
    ]);
    const mine = await listMyTasks(ctx, world.worker, { timeZone: 'UTC' });
    expect(mine.items.map(({ reference, parent }) => [reference, parent])).toEqual([
      [ref(2), ref(1)],
    ]);
  });
});
