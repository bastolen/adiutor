/**
 * @file Integration tests for links between tasks (decision 0088): linking
 * two tasks of a project by the other's number, as related or with one
 * blocking the other, with an entry on both saying how as seen from each;
 * removing the link; the refusals (itself, another project, a pair linked
 * another way, the limit on either side), also when two changes to a pair
 * come at the same moment; who may make them; and what the task's page shows
 * of its links, only within the project.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, task, taskEntry, taskLink } from '@/db/schema';
import { MAX_TASK_LINKS } from '@/lib/input-rules';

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
import { getTask } from './detail';
import { linkTask, unlinkTask } from './links';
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
 * The numbers of the world's project's tasks, by ID.
 *
 * @returns The numbers.
 */
async function numbers(): Promise<Map<string, number>> {
  return new Map(
    (
      await db
        .select({ id: task.id, number: task.number })
        .from(task)
        .where(eq(task.projectId, world.project.id))
    ).map(({ id, number }) => [id, number]),
  );
}

/**
 * Reads the link entries of the project's tasks, oldest first.
 *
 * @returns Each entry as "task to other-task kind", by the tasks' numbers.
 */
async function linkEntries(): Promise<string[]> {
  const rows = await db
    .select({
      taskId: taskEntry.taskId,
      to: taskEntry.toValue,
      otherTaskId: taskEntry.otherTaskId,
      linkKind: taskEntry.linkKind,
    })
    .from(taskEntry)
    .innerJoin(task, eq(task.id, taskEntry.taskId))
    .where(and(eq(task.projectId, world.project.id), eq(taskEntry.kind, 'link')))
    .orderBy(asc(taskEntry.id));
  const byId = await numbers();
  return rows.map(
    (row) =>
      `${byId.get(row.taskId)} ${row.to ?? ''} ${byId.get(row.otherTaskId ?? '') ?? '?'} ${row.linkKind ?? ''}`,
  );
}

/**
 * Reads the stored links between the project's tasks.
 *
 * @returns Each as "task kind other-task", lower ID first, by the tasks' numbers.
 */
async function storedLinks(): Promise<string[]> {
  const rows = await db
    .select({ taskId: taskLink.taskId, otherTaskId: taskLink.otherTaskId, kind: taskLink.kind })
    .from(taskLink)
    .where(inArray(taskLink.taskId, ids))
    .orderBy(asc(taskLink.id));
  const byId = await numbers();
  return rows.map((row) => `${byId.get(row.taskId)} ${row.kind} ${byId.get(row.otherTaskId)}`);
}

/**
 * Reads a task's last activity as stored.
 *
 * @param id - The task.
 * @returns When it was last active.
 */
async function lastActivity(id: string): Promise<Date | undefined> {
  const [row] = await db
    .select({ lastActivityAt: task.lastActivityAt })
    .from(task)
    .where(eq(task.id, id));
  return row?.lastActivityAt;
}

describe('linkTask', () => {
  it('links two tasks either way round, with an entry on each saying how', async () => {
    expect(await linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'blocks' })).toEqual(
      { changed: true, other: ref(2) },
    );
    expect(
      await linkTask(ctx, world.staff, { task: ref(3), other: '#1', kind: 'related' }),
    ).toEqual({ changed: true, other: ref(1) });
    expect(await storedLinks()).toEqual(['1 blocks 2', '1 related 3']);
    expect(await linkEntries()).toEqual([
      '1 added 2 blocks',
      '2 added 1 blocked_by',
      '3 added 1 related',
      '1 added 3 related',
    ]);
    const [entry] = await db
      .select({ authorId: taskEntry.authorId, createdAt: taskEntry.createdAt })
      .from(taskEntry)
      .where(and(eq(taskEntry.taskId, ids[1]), eq(taskEntry.kind, 'link')));
    expect(entry?.authorId).toBe(world.worker.id);
    expect(await lastActivity(ids[1])).toEqual(entry?.createdAt);
  });

  it('stores a link made from the later task the other way round', async () => {
    await linkTask(ctx, world.worker, { task: ref(2), other: '1', kind: 'blocked_by' });
    expect(await storedLinks()).toEqual(['1 blocks 2']);
    expect(await linkEntries()).toEqual(['2 added 1 blocked_by', '1 added 2 blocks']);
  });

  it('reads the number with the project’s key in any case, and changes nothing the second time', async () => {
    const typed = `${world.key.toLowerCase()}-2`;
    expect(
      await linkTask(ctx, world.worker, { task: ref(1), other: typed, kind: 'related' }),
    ).toEqual({ changed: true, other: ref(2) });
    // The same link, seen from the other task.
    expect(
      await linkTask(ctx, world.worker, { task: ref(2), other: ` ${ref(1)} `, kind: 'related' }),
    ).toEqual({ changed: false, other: ref(1) });
    expect(await linkEntries()).toHaveLength(2);
  });

  it('refuses the task itself, another project, an unknown number, nothing typed and an unknown kind', async () => {
    /**
     * Linking what was typed to task 1.
     *
     * @param typed - What was typed.
     * @returns How it ended.
     */
    const link = (typed: string) =>
      outcome(() => linkTask(ctx, world.worker, { task: ref(1), other: typed, kind: 'related' }));
    const other = await storeProject(db, {});
    await storeTask(db, other.id);
    expect(await link('1')).toBe('invalid: errors.tasks.links.self');
    expect(await link(`${other.key}-1`)).toBe('invalid: errors.tasks.links.otherProject');
    expect(await link('ZZZZ-1')).toBe('invalid: errors.tasks.links.otherProject');
    expect(await link('99')).toBe('invalid: errors.tasks.links.unknown');
    expect(await link('the second one')).toBe('invalid: errors.tasks.links.unknown');
    await expect(
      linkTask(ctx, world.worker, { task: ref(1), other: ' ', kind: 'related' }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'duplicates' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(await storedLinks()).toEqual([]);
  });

  it('changes nothing without being seen: a pair linked another way is unlinked first', async () => {
    await linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'blocks' });
    try {
      await linkTask(ctx, world.worker, { task: ref(2), other: '1', kind: 'blocks' });
      expect.unreachable('A link changed its kind.');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'invalid',
        key: 'errors.tasks.links.alreadyLinked',
        values: { task: ref(1) },
      });
    }
    expect(await storedLinks()).toEqual(['1 blocks 2']);
  });

  it(`refuses a link to a task with ${MAX_TASK_LINKS} links, on either side`, async () => {
    const extra = [];
    for (let n = 0; n < MAX_TASK_LINKS; n += 1) {
      // eslint-disable-next-line no-await-in-loop -- Numbered in order.
      extra.push(await storeTask(db, world.project.id));
    }
    await db
      .insert(taskLink)
      .values(
        extra.map(({ id }) =>
          ids[0] < id
            ? { taskId: ids[0], otherTaskId: id, kind: 'related' as const }
            : { taskId: id, otherTaskId: ids[0], kind: 'related' as const },
        ),
      );
    expect(
      await outcome(() =>
        linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'blocks' }),
      ),
    ).toBe('invalid: errors.tasks.links.full');
    await expect(
      linkTask(ctx, world.worker, { task: ref(2), other: '1', kind: 'blocks' }),
    ).rejects.toMatchObject({
      key: 'errors.tasks.links.otherFull',
      values: { task: ref(1), maximum: MAX_TASK_LINKS },
    });
  });

  it('lets two changes to a pair take turns, so they’re linked once', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // Task 2 blocking task 1, holding both rows until the other change waits for them.
        await tx
          .select({ id: task.id })
          .from(task)
          .where(inArray(task.id, [ids[0], ids[1]]))
          .orderBy(asc(task.id))
          .for('no key update');
        await tx
          .insert(taskLink)
          .values({ taskId: ids[0], otherTaskId: ids[1], kind: 'blocked_by' });
      },
      () => linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'related' }),
    );
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.tasks.links.alreadyLinked' },
    });
    expect(await storedLinks()).toEqual(['1 blocked_by 2']);
  });

  it('lets only whoever works on the project link tasks, and refuses an archived project and signing in as someone', async () => {
    /**
     * Someone's linking of task 2 to task 1.
     *
     * @param actor - Who links it.
     * @returns How it ended.
     */
    const link = (actor: Actor) =>
      outcome(() => linkTask(ctx, actor, { task: ref(1), other: '2', kind: 'related' }));
    expect(await link(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await link(world.watcher)).toBe('forbidden: errors.forbidden');
    expect(await link(world.finance)).toBe('forbidden: errors.forbidden');
    expect(await link(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await link(world.otherStaff)).toBe('not_found: errors.notFound');
    expect(await link(world.outsider)).toBe('not_found: errors.notFound');
    expect(await link(signedInAs(world.worker, world.manager))).toMatch(/^signed_in_as/);
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await link(world.worker)).toBe('invalid: errors.projects.archived');
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await fillRateLimitBucket(
      db,
      `task-change:user:${world.worker.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await link(world.worker)).toBe('rate_limited: errors.tooManyAttempts');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await link(world.staff)).toBe('not_found: errors.notFound');
    expect(await storedLinks()).toEqual([]);
  });
});

describe('unlinkTask', () => {
  it('removes a link from either task, with an entry on each, and changes nothing the second time', async () => {
    await linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'blocks' });
    expect(await unlinkTask(ctx, world.staff, { task: ref(2), other: ref(1) })).toEqual({
      changed: true,
      other: ref(1),
    });
    expect(await storedLinks()).toEqual([]);
    expect(await unlinkTask(ctx, world.staff, { task: ref(2), other: ref(1) })).toEqual({
      changed: false,
      other: ref(1),
    });
    // Task 3 was never linked to task 1.
    expect(await unlinkTask(ctx, world.staff, { task: ref(1), other: ref(3) })).toEqual({
      changed: false,
      other: ref(3),
    });
    expect(await linkEntries()).toEqual([
      '1 added 2 blocks',
      '2 added 1 blocked_by',
      '2 removed 1 blocked_by',
      '1 removed 2 blocks',
    ]);
  });

  it('finds no task of another project or number, and lets only whoever works on the project unlink', async () => {
    await linkTask(ctx, world.worker, { task: ref(1), other: '2', kind: 'related' });
    const other = await storeProject(db, {});
    await storeTask(db, other.id);
    /**
     * Someone's removal of a link from task 1.
     *
     * @param actor - Who removes it.
     * @param linked - The linked task, as the page names it.
     * @returns How it ended.
     */
    const unlink = (actor: Actor, linked = ref(2)) =>
      outcome(() => unlinkTask(ctx, actor, { task: ref(1), other: linked }));
    expect(await unlink(world.worker, `${other.key}-1`)).toBe('not_found: errors.notFound');
    expect(await unlink(world.worker, ref(99))).toBe('not_found: errors.notFound');
    expect(await unlink(world.worker, '2')).toBe('not_found: errors.notFound');
    expect(await unlink(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await unlink(world.outsider)).toBe('not_found: errors.notFound');
    expect(await unlink(signedInAs(world.worker, world.manager))).toMatch(/^signed_in_as/);
    expect(await storedLinks()).toEqual(['1 related 2']);
  });
});

describe('reading links', () => {
  it('shows a task’s links as seen from it, blockers first, with the entries naming them', async () => {
    await storeTaskParticipant(db, ids[1], world.staff.id, 'assignee');
    await linkTask(ctx, world.worker, { task: ref(1), other: '3', kind: 'related' });
    await linkTask(ctx, world.worker, { task: ref(2), other: '1', kind: 'blocks' });
    await db.update(task).set({ status: 'done', dueOn: '2026-12-20' }).where(eq(task.id, ids[1]));

    const first = await getTask(ctx, world.follower, ref(1));
    expect(first.links).toEqual([
      {
        kind: 'blocked_by',
        reference: ref(2),
        title: 'Replace the hero image',
        status: 'done',
        priority: 'normal',
        dueOn: '2026-12-20',
        assignees: [expect.objectContaining({ name: expect.any(String), userId: null })],
      },
      {
        kind: 'related',
        reference: ref(3),
        title: 'Write the copy',
        status: 'todo',
        priority: 'normal',
        dueOn: null,
        assignees: [],
      },
    ]);
    expect(
      first.history.entries.map(({ kind, to, otherTask, linkKind }) => [
        kind,
        to,
        otherTask?.reference,
        linkKind,
      ]),
    ).toEqual([
      ['link', 'added', ref(2), 'blocked_by'],
      ['link', 'added', ref(3), 'related'],
    ]);
    const second = await getTask(ctx, world.follower, ref(2));
    expect(second.links.map(({ kind, reference }) => [kind, reference])).toEqual([
      ['blocks', ref(1)],
    ]);
    expect(second.history.entries.map(({ linkKind }) => linkKind)).toEqual(['blocks']);
  });

  it('never shows a task of another project as a link or in an entry', async () => {
    const other = await storeTaskProject();
    const elsewhere = await storeTask(db, other.project.id);
    await db
      .insert(taskLink)
      .values(
        ids[0] < elsewhere.id
          ? { taskId: ids[0], otherTaskId: elsewhere.id, kind: 'related' }
          : { taskId: elsewhere.id, otherTaskId: ids[0], kind: 'related' },
      );
    await storeTaskEntry(db, ids[0], {
      kind: 'link',
      body: null,
      toValue: 'added',
      otherTaskId: elsewhere.id,
      linkKind: 'related',
    });
    const first = await getTask(ctx, world.worker, ref(1));
    expect(first.links).toEqual([]);
    expect(first.history.entries.map(({ otherTask }) => otherTask)).toEqual([null]);
  });
});
