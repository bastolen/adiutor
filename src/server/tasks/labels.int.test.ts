/**
 * @file Integration tests for a task's labels (decision 0088): putting its
 * project's labels on a task and taking them off, an entry for each and its
 * last activity moving; the refusals (another project's label or an unknown
 * one, an archived one, also when it's archived at the same moment, the
 * limit per task); who may change them; and what the task's page, the Tasks
 * table, the board and My tasks show of them, the table and the board
 * filtered by them, only ever the task's own project's labels.
 */
import { and, asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectLabel, task, taskEntry, taskLabel } from '@/db/schema';
import { MAX_LABEL_FILTER, MAX_LABELS_PER_TASK, MAX_PROJECT_LABELS } from '@/lib/input-rules';

import {
  atTheSameMoment,
  fillRateLimitBucket,
  inSequence,
  saveSettings,
  signedInAs,
  storeLabel,
  storeProject,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { lockProjectForChange } from '../projects';
import { RATE_LIMITS } from '../rate-limit';
import { listTaskBoard } from './board';
import { getTask } from './detail';
import { changeTaskLabels } from './labels';
import { listTasks } from './list';
import { listMyTasks } from './my-tasks';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
/** The project's first task, last active long ago. */
let taskId: string;
/** Its reference, e.g. `WEB-1`. */
let ref: string;
/** The project's labels, by key. */
let labels: Record<'copy' | 'design' | 'review', { id: string }>;

beforeEach(async () => {
  world = await storeTaskProject();
  const stored = await storeTask(db, world.project.id, { lastActivityAt: new Date(0) });
  taskId = stored.id;
  ref = `${world.key}-${stored.number}`;
  labels = {
    copy: await storeLabel(db, world.project.id, { key: 'copy', name: 'Copy', tone: 'blue' }),
    design: await storeLabel(db, world.project.id),
    review: await storeLabel(db, world.project.id, {
      key: 'review',
      name: 'Needs review',
      tone: 'yellow',
    }),
  };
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
 * Changes the first task's labels, as the dialog sends them.
 *
 * @param actor - Who does it.
 * @param add - The keys to put on it.
 * @param remove - The keys to take off.
 * @returns How it ended.
 */
const change = (actor: Actor, add: string[], remove: string[] = []) =>
  outcome(() => changeTaskLabels(ctx, actor, { task: ref, add, remove }));

/**
 * The keys of the labels on a task, as stored.
 *
 * @param id - The task; the first one unless it's given.
 * @returns The keys, sorted.
 */
async function onTask(id = taskId): Promise<string[]> {
  const rows = await db
    .select({ key: projectLabel.key })
    .from(taskLabel)
    .innerJoin(projectLabel, eq(projectLabel.id, taskLabel.labelId))
    .where(eq(taskLabel.taskId, id));
  return rows.map(({ key }) => key).sort();
}

/**
 * The first task's labels entries, oldest first.
 *
 * @returns Each as "added key" or "removed key".
 */
async function labelEntries(): Promise<string[]> {
  const rows = await db
    .select({ to: taskEntry.toValue, key: projectLabel.key })
    .from(taskEntry)
    .innerJoin(projectLabel, eq(projectLabel.id, taskEntry.labelId))
    .where(and(eq(taskEntry.taskId, taskId), eq(taskEntry.kind, 'labels')))
    .orderBy(asc(taskEntry.id));
  return rows.map(({ to, key }) => `${to ?? ''} ${key}`);
}

/**
 * Puts a label on a task directly.
 *
 * @param id - The task.
 * @param labelId - The label.
 */
async function putOn(id: string, labelId: string): Promise<void> {
  await db.insert(taskLabel).values({ taskId: id, labelId });
}

describe('changeTaskLabels', () => {
  it('puts labels on a task and takes them off, an entry for each, moving its last activity', async () => {
    expect(await change(world.worker, ['design', 'copy'])).toBe('{"added":2,"removed":0}');
    const [{ lastActivityAt } = { lastActivityAt: new Date(0) }] = await db
      .select({ lastActivityAt: task.lastActivityAt })
      .from(task)
      .where(eq(task.id, taskId));
    expect(lastActivityAt.getTime()).toBeGreaterThan(0);

    // A key in both lists is added; one that's on already isn't added again.
    expect(await change(world.worker, ['review', 'copy'], ['design', 'review'])).toBe(
      '{"added":1,"removed":1}',
    );
    expect(await onTask()).toEqual(['copy', 'review']);
    expect(await change(world.worker, ['copy'], ['design'])).toBe('{"added":0,"removed":0}');
    expect(await labelEntries()).toEqual([
      'added design',
      'added copy',
      'added review',
      'removed design',
    ]);
    const [entryAuthor] = await db
      .selectDistinct({ authorId: taskEntry.authorId })
      .from(taskEntry)
      .where(eq(taskEntry.taskId, taskId));
    expect(entryAuthor?.authorId).toBe(world.worker.id);
  });

  it('gives one answer for another project’s label, an unknown one and anything else', async () => {
    const other = await storeProject(db);
    await storeLabel(db, other.id, { key: 'launch', name: 'Launch' });
    expect(await change(world.worker, ['launch'])).toBe('invalid: errors.tasks.labels.unknown');
    expect(await change(world.worker, ['nope'])).toBe('invalid: errors.tasks.labels.unknown');
    expect(await change(world.worker, ['design', 'Not a key'])).toBe(
      'invalid: errors.tasks.labels.unknown',
    );
    // There's nothing to take off a task that hasn't got it.
    expect(await change(world.worker, [], ['launch', 'nope'])).toBe('{"added":0,"removed":0}');
    expect(await onTask()).toEqual([]);
    await expect(
      changeTaskLabels(ctx, world.worker, {
        task: ref,
        add: Array.from({ length: MAX_PROJECT_LABELS + 1 }, (_, index) => `label_${index}`),
        remove: [],
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('puts no archived label on a task, and keeps it on one that has it until it’s taken off', async () => {
    await db
      .update(projectLabel)
      .set({ archivedAt: new Date() })
      .where(eq(projectLabel.id, labels.review.id));
    await expect(
      changeTaskLabels(ctx, world.worker, { task: ref, add: ['review'], remove: [] }),
    ).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.tasks.labels.archived',
      values: { label: 'Needs review' },
    });

    await putOn(taskId, labels.review.id);
    expect(await change(world.worker, ['review', 'copy'])).toBe('{"added":1,"removed":0}');
    expect(await change(world.worker, [], ['review'])).toBe('{"added":0,"removed":1}');
    expect(await onTask()).toEqual(['copy']);
  });

  it(`holds at most ${MAX_LABELS_PER_TASK} labels on a task`, async () => {
    const more = await inSequence(
      Array.from({ length: MAX_LABELS_PER_TASK }, (_, index) => index + 1),
      (index) =>
        storeLabel(db, world.project.id, { key: `label_${index}`, name: `Label ${index}` }),
    );
    await inSequence(more.slice(0, MAX_LABELS_PER_TASK - 1), ({ id }) => putOn(taskId, id));
    expect(await change(world.worker, ['design'])).toBe('{"added":1,"removed":0}');
    expect(await change(world.worker, ['copy'])).toBe('invalid: errors.tasks.labels.full');
    // One taken off for one put on fits; taking one off always does.
    expect(await change(world.worker, ['copy'], ['design'])).toBe('{"added":1,"removed":1}');
    expect(await change(world.worker, [], ['copy'])).toBe('{"added":0,"removed":1}');
    expect(await onTask()).toHaveLength(MAX_LABELS_PER_TASK - 1);
  });

  it('lets only whoever works on the project change them, and refuses an archived project and signing in as someone', async () => {
    expect(await change(world.staff, ['design'])).toBe('{"added":1,"removed":0}');
    expect(await change(world.follower, ['copy'])).toBe('forbidden: errors.forbidden');
    expect(await change(world.watcher, ['copy'])).toBe('forbidden: errors.forbidden');
    expect(await change(world.finance, ['copy'])).toBe('forbidden: errors.forbidden');
    expect(await change(world.manager, ['copy'])).toBe('forbidden: errors.forbidden');
    expect(await change(world.otherStaff, ['copy'])).toBe('not_found: errors.notFound');
    expect(await change(world.outsider, ['copy'])).toBe('not_found: errors.notFound');
    expect(await change(signedInAs(world.worker, world.manager), ['copy'])).toMatch(
      /^signed_in_as/,
    );
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await change(world.worker, ['copy'])).toBe('invalid: errors.projects.archived');
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await fillRateLimitBucket(
      db,
      `task-change:user:${world.worker.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await change(world.worker, ['copy'])).toBe('rate_limited: errors.tooManyAttempts');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await change(world.staff, ['copy'])).toBe('not_found: errors.notFound');
    expect(await onTask()).toEqual(['design']);
  });

  it('takes turns with archiving the label: archived first, it’s refused', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // Archiving it, as `archiveProjectLabel` does, holding the project's row.
        await lockProjectForChange(tx, world.manager, world.project.id, 'project:edit', {
          throughCompanies: true,
        });
        await tx
          .update(projectLabel)
          .set({ archivedAt: new Date() })
          .where(eq(projectLabel.id, labels.copy.id));
      },
      () => changeTaskLabels(ctx, world.worker, { task: ref, add: ['copy'], remove: [] }),
    );
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.tasks.labels.archived' },
    });
    expect(await onTask()).toEqual([]);
  });
});

describe('reading a task’s labels', () => {
  it('shows them and the entries naming them to every reader, and the choices to whoever may change them', async () => {
    await db
      .update(projectLabel)
      .set({ archivedAt: new Date() })
      .where(eq(projectLabel.id, labels.review.id));
    const old = await storeLabel(db, world.project.id, {
      key: 'old',
      name: 'Old',
      archivedAt: new Date(),
    });
    await putOn(taskId, labels.review.id);
    await putOn(taskId, labels.design.id);
    await storeTaskEntry(db, taskId, {
      kind: 'labels',
      body: null,
      authorId: world.worker.id,
      labelId: labels.review.id,
      toValue: 'added',
    });

    const forWorker = await getTask(ctx, world.worker, ref);
    expect(forWorker.labels).toEqual([
      { key: 'design', name: 'Design', tone: 'grey', archived: false },
      { key: 'review', name: 'Needs review', tone: 'yellow', archived: true },
    ]);
    expect(forWorker.history.entries[0]).toMatchObject({
      kind: 'labels',
      to: 'added',
      label: { key: 'review', name: 'Needs review', tone: 'yellow' },
      milestone: null,
    });
    // Those in use, and the archived one the task has; never another archived one.
    expect(forWorker.choices?.labels.map(({ key }) => key)).toEqual(['copy', 'design', 'review']);
    expect(forWorker.choices?.labels.some(({ key }) => key === old.key)).toBe(false);

    const forWatcher = await getTask(ctx, world.watcher, ref);
    expect(forWatcher.labels.map(({ name }) => name)).toEqual(['Design', 'Needs review']);
    expect(forWatcher.history.entries[0]?.label?.name).toBe('Needs review');
    expect(forWatcher.choices).toBeNull();
    expect((await getTask(ctx, signedInAs(world.worker, world.manager), ref)).choices).toBeNull();
  });

  it('never shows another project’s label, whatever a row says', async () => {
    const other = await storeProject(db);
    const elsewhere = await storeLabel(db, other.id, { key: 'launch', name: 'Launch' });
    await putOn(taskId, elsewhere.id);
    await storeTaskEntry(db, taskId, {
      kind: 'labels',
      body: null,
      labelId: elsewhere.id,
      toValue: 'added',
    });
    const shown = await getTask(ctx, world.worker, ref);
    expect(shown.labels).toEqual([]);
    expect(shown.history.entries[0]?.label).toBeNull();
    const [listed] = (await listTasks(ctx, world.worker, world.key, { timeZone: 'UTC' })).items;
    expect(listed?.labels).toEqual([]);
  });
});

describe('the Labels filter', () => {
  /** A task with Copy and Design, one with Design, and one without labels, by reference. */
  let refs: { both: string; design: string; none: string };

  beforeEach(async () => {
    await putOn(taskId, labels.copy.id);
    await putOn(taskId, labels.design.id);
    const design = await storeTask(db, world.project.id);
    await putOn(design.id, labels.design.id);
    const none = await storeTask(db, world.project.id);
    refs = {
      both: ref,
      design: `${world.key}-${design.number}`,
      none: `${world.key}-${none.number}`,
    };
  });

  /**
   * The references the Tasks table lists, filtered by labels.
   *
   * @param keys - The filter.
   * @returns The references, sorted.
   */
  const listed = async (keys: string[]) =>
    (await listTasks(ctx, world.watcher, world.key, { timeZone: 'UTC', labels: keys })).items
      .map(({ reference }) => reference)
      .sort();

  it('lists the tasks with every label chosen, each with its labels by name', async () => {
    expect(await listed(['design'])).toEqual([refs.both, refs.design].sort());
    expect(await listed(['design', 'copy'])).toEqual([refs.both]);
    expect(await listed(['review'])).toEqual([]);
    // An archived label still finds the tasks that have it.
    await db
      .update(projectLabel)
      .set({ archivedAt: new Date() })
      .where(eq(projectLabel.id, labels.copy.id));
    expect(await listed(['copy'])).toEqual([refs.both]);

    const { items } = await listTasks(ctx, world.watcher, world.key, {
      timeZone: 'UTC',
      sort: 'created',
      dir: 'asc',
    });
    expect(items.map((item) => item.labels.map(({ name, tone }) => `${name} ${tone}`))).toEqual([
      ['Copy blue', 'Design grey'],
      ['Design grey'],
      [],
    ]);
  });

  it(`ignores a key no label of the project has, and every key after the first ${MAX_LABEL_FILTER}`, async () => {
    const other = await storeProject(db);
    await storeLabel(db, other.id, { key: 'launch', name: 'Launch' });
    const every = [refs.both, refs.design, refs.none].sort();
    expect(await listed(['launch'])).toEqual(every);
    expect(await listed(['nope', 'Not a key'])).toEqual(every);
    expect(await listed(['nope', 'copy'])).toEqual([refs.both]);
    // Only the first five keys count: Copy, the sixth, narrows nothing.
    const fillers = Array.from({ length: MAX_LABEL_FILTER - 1 }, (_, index) => `none_${index}`);
    expect(await listed(['design', ...fillers, 'copy'])).toEqual([refs.both, refs.design].sort());
    expect(await listed(['design', ...fillers.slice(1), 'copy'])).toEqual([refs.both]);
  });

  it('narrows the board alike, its cards with their labels', async () => {
    const board = await listTaskBoard(ctx, world.watcher, world.key, {
      timeZone: 'UTC',
      labels: ['copy'],
    });
    const cards = board.lanes.flatMap(({ items }) => items);
    expect(
      cards.map(({ reference, labels: shown }) => [reference, shown.map(({ key }) => key)]),
    ).toEqual([[refs.both, ['copy', 'design']]]);
  });

  it('shows each task’s labels in My tasks too', async () => {
    await storeTaskParticipant(db, taskId, world.worker.id, 'assignee');
    const { items } = await listMyTasks(ctx, world.worker, { timeZone: 'UTC' });
    expect(items.map((item) => [item.reference, item.labels.map(({ key }) => key)])).toEqual([
      [refs.both, ['copy', 'design']],
    ]);
  });
});
