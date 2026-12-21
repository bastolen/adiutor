/**
 * @file Integration tests for reading a task (decision 0088): what every
 * reader of the project sees, the earlier versions only the staff see (at
 * most the newest of each text, with how many older ones there are), a
 * person's ID only with `users:view`, who's assigned and subscribed (only
 * while they still work on the project or read it), where an edit may start
 * (never while signed in as someone, nor once the task is closed), the
 * history newest first a chunk at a time, and a task nobody may see.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { projectCompany, task, taskTextVersion, user } from '@/db/schema';

import {
  inSequence,
  memberActor,
  saveSettings,
  signedInAs,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { getTask, SHOWN_TASK_TEXT_VERSIONS, TASK_HISTORY_CHUNK } from './detail';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;
let commentId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (
    await storeTask(db, world.project.id, {
      description: 'The new one.',
      descriptionEditedAt: new Date('2026-12-02T10:00:00Z'),
      createdBy: world.worker.id,
      priority: 'high',
      dueOn: '2026-12-18',
    })
  ).id;
  ref = `${world.key}-1`;
  commentId = (
    await storeTaskEntry(db, taskId, {
      authorId: world.follower.id,
      createdAt: new Date('2026-12-03T10:00:00Z'),
    })
  ).id;
  await storeTaskEntry(db, taskId, {
    kind: 'status',
    body: null,
    fromValue: 'todo',
    toValue: 'in_progress',
    authorId: world.staff.id,
    createdAt: new Date('2026-12-04T10:00:00Z'),
  });
  await db.insert(taskTextVersion).values([
    { taskId, body: 'The old one.', bodyFormat: 'markdown', editedBy: world.staff.id },
    {
      taskId,
      entryId: commentId,
      body: 'Looks fine.',
      bodyFormat: 'markdown',
      editedBy: world.follower.id,
    },
  ]);
});

/**
 * How reading the task ends for someone.
 *
 * @param actor - Who reads it.
 * @returns The task, or the service error's code.
 */
async function read(actor: Actor) {
  try {
    return await getTask(ctx, actor, ref);
  } catch (error) {
    if (error instanceof ServiceError) {
      return error.code;
    }
    throw error;
  }
}

describe('getTask', () => {
  it('shows the task and its history, newest first, to everyone who reads the project', async () => {
    const view = await getTask(ctx, world.watcher, ref.toLowerCase());
    expect(view).toMatchObject({
      reference: ref,
      title: 'Replace the hero image',
      status: 'todo',
      priority: 'high',
      dueOn: '2026-12-18',
      description: { text: 'The new one.', format: 'markdown' },
      createdBy: { userId: null, name: expect.any(String), staff: false, isViewer: false },
      project: { key: world.key, archived: false },
      permissions: ['project:view', 'project:subscribe'],
      history: { total: 2, earlierChunks: 0 },
    });
    expect(view.description.editedAt).toEqual(new Date('2026-12-02T10:00:00Z'));
    expect(view.history.entries.map(({ kind, from, to }) => ({ kind, from, to }))).toEqual([
      { kind: 'status', from: 'todo', to: 'in_progress' },
      { kind: 'comment', from: null, to: null },
    ]);
    expect(view.history.entries[0]?.author).toMatchObject({ userId: null, staff: true });
    expect(view.history.entries[1]?.body).toMatchObject({ text: 'Looks good.' });
  });

  it('gives the earlier versions and the IDs only to the staff', async () => {
    const forCompany = await getTask(ctx, world.worker, ref);
    expect(forCompany.description.versions).toBeUndefined();
    expect(forCompany.history.entries[1]?.body?.versions).toBeUndefined();
    expect(forCompany.createdBy).toMatchObject({ userId: null, isViewer: true });

    const forStaff = await getTask(ctx, world.manager, ref);
    expect(forStaff.description.versions).toEqual([
      {
        id: expect.any(String),
        text: 'The old one.',
        deleted: false,
        format: 'markdown',
        editedBy: expect.objectContaining({ userId: world.staff.id, staff: true }),
        at: expect.any(Date),
      },
    ]);
    expect(forStaff.history.entries[1]?.body?.versions).toEqual([
      expect.objectContaining({ text: 'Looks fine.' }),
    ]);
    expect(forStaff.createdBy.userId).toBe(world.worker.id);
  });

  it('gives the staff a text’s newest versions with how many older ones there are, and everyone the count', async () => {
    // One version of each text is stored before each test; these come after it, in one
    // statement, so each one's ID comes after the one before.
    const added = SHOWN_TASK_TEXT_VERSIONS + 4;
    await db.insert(taskTextVersion).values(
      Array.from({ length: added }, (_, index) => ({
        taskId,
        body: `Version ${index + 1}.`,
        bodyFormat: 'markdown' as const,
        editedBy: world.worker.id,
      })),
    );

    const forStaff = await getTask(ctx, world.manager, ref);
    const shown = forStaff.description.versions?.map(({ text }) => text);
    expect(shown).toHaveLength(SHOWN_TASK_TEXT_VERSIONS);
    expect(shown?.[0]).toBe(`Version ${added}.`);
    expect(shown?.at(-1)).toBe('Version 5.');
    expect(forStaff.description.olderVersions).toBe(5);
    const comment = forStaff.history.entries[1]?.body;
    expect(comment?.versions?.map(({ text }) => text)).toEqual(['Looks fine.']);
    expect(comment?.olderVersions).toBeUndefined();

    // Someone at a company gets no versions, but the count their edit sends back.
    const forWorker = await getTask(ctx, world.worker, ref);
    expect(forWorker.description.versions).toBeUndefined();
    expect(forWorker.description.olderVersions).toBeUndefined();
    expect(forWorker.description.edit).toEqual({ markdown: 'The new one.', edits: added + 1 });
    const forFollower = await getTask(ctx, world.follower, ref);
    expect(forFollower.history.entries[1]?.body?.edit).toEqual({
      markdown: 'Looks good.',
      edits: 1,
    });
  });

  it('lets an edit start only where the reader may make it', async () => {
    const worker = await getTask(ctx, world.worker, ref);
    expect(worker.description.edit).toEqual({ markdown: 'The new one.', edits: 1 });
    expect(worker.history.entries[1]?.body?.edit).toBeUndefined();

    const follower = await getTask(ctx, world.follower, ref);
    expect(follower.description.edit).toBeUndefined();
    expect(follower.history.entries[1]?.body?.edit).toEqual({ markdown: 'Looks good.', edits: 1 });

    const signedIn = await getTask(ctx, signedInAs(world.follower, world.manager), ref);
    expect(signedIn.history.entries[1]?.body?.edit).toBeUndefined();
    expect(signedIn.description.versions).toBeUndefined();

    await db.update(task).set({ status: 'done' }).where(eq(task.id, taskId));
    const closed = await getTask(ctx, world.worker, ref);
    expect(closed.description.edit).toBeUndefined();
  });

  it('loads the history a chunk at a time, newest first', async () => {
    await Promise.all(
      Array.from({ length: TASK_HISTORY_CHUNK }, (_, index) =>
        storeTaskEntry(db, taskId, {
          body: `Comment ${index}`,
          authorId: world.staff.id,
          createdAt: new Date(Date.UTC(2026, 11, 10, 0, index)),
        }),
      ),
    );
    const latest = await getTask(ctx, world.staff, ref);
    expect(latest.history.total).toBe(TASK_HISTORY_CHUNK + 2);
    expect(latest.history.entries).toHaveLength(TASK_HISTORY_CHUNK);
    expect(latest.history.entries[0]?.body?.text).toBe(`Comment ${TASK_HISTORY_CHUNK - 1}`);
    const all = await getTask(ctx, world.staff, ref, { earlier: 1 });
    expect(all.history.entries).toHaveLength(TASK_HISTORY_CHUNK + 2);
    expect(all.history.earlierChunks).toBe(1);
    expect((await getTask(ctx, world.staff, ref, { earlier: -3 })).history.earlierChunks).toBe(0);
  });

  it('shows who is assigned and subscribed by name, as long as they still work on it or are in it', async () => {
    const companyAdmin = await memberActor(db, world.workCompanyId, 'admin');
    await db.update(user).set({ name: 'Ann Support' }).where(eq(user.id, world.staff.id));
    await db.update(user).set({ name: 'Zoe Client' }).where(eq(user.id, world.worker.id));
    await inSequence(
      [
        [world.staff, 'assignee'],
        [world.worker, 'assignee'],
        [world.watcher, 'assignee'],
        [world.worker, 'subscriber'],
        [world.follower, 'subscriber'],
        [world.manager, 'subscriber'],
        [world.outsider, 'subscriber'],
        [companyAdmin, 'subscriber'],
      ] as const,
      ([person, role]) => storeTaskParticipant(db, taskId, person.id, role),
    );
    await storeTaskEntry(db, taskId, {
      kind: 'assignees',
      body: null,
      authorId: world.staff.id,
      personId: world.worker.id,
      toValue: 'assigned',
      createdAt: new Date('2026-12-05T10:00:00Z'),
    });
    // Ann took herself off before that.
    await storeTaskEntry(db, taskId, {
      kind: 'assignees',
      body: null,
      authorId: world.staff.id,
      personId: world.staff.id,
      toValue: 'unassigned',
      createdAt: new Date('2026-12-04T10:00:00Z'),
    });

    const forCompany = await getTask(ctx, world.follower, ref);
    // The Watcher doesn't work on the project and the outsider doesn't read it: neither counts.
    expect(forCompany.assignees.map(({ name }) => name)).toEqual(['Ann Support', 'Zoe Client']);
    expect(forCompany.assignees.map(({ userId, staff }) => ({ userId, staff }))).toEqual([
      { userId: null, staff: true },
      { userId: null, staff: false },
    ]);
    // A Manager who isn't in the project doesn't follow its tasks, whatever their row says.
    expect(forCompany.subscribers.map(({ name }) => name).sort()).toEqual(
      [companyAdmin.name, world.follower.name, 'Zoe Client'].sort(),
    );
    expect(forCompany.subscribed).toBe(true);
    expect(forCompany.history.entries[0]).toMatchObject({
      kind: 'assignees',
      to: 'assigned',
      person: { userId: null, name: 'Zoe Client', staff: false },
      personIsAuthor: false,
    });
    // Without IDs to compare, the reader is told who took themselves off.
    expect(forCompany.history.entries[1]).toMatchObject({
      kind: 'assignees',
      to: 'unassigned',
      person: { userId: null, name: 'Ann Support' },
      personIsAuthor: true,
    });
    expect(forCompany.history.entries[2]).toMatchObject({ person: null, personIsAuthor: false });

    const forStaff = await getTask(ctx, world.staff, ref);
    expect(forStaff.assignees[0]).toMatchObject({ userId: world.staff.id, isViewer: true });
    expect(forStaff.history.entries[0]?.person?.userId).toBe(world.worker.id);
    expect(forStaff.subscribed).toBe(false);

    // Lowering the company to Follow takes its people off the assignees, not the subscribers.
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.companyId, world.workCompanyId));
    const lowered = await getTask(ctx, world.follower, ref);
    expect(lowered.assignees.map(({ name }) => name)).toEqual(['Ann Support']);
    expect(lowered.subscribers.map(({ name }) => name)).toContain('Zoe Client');

    // A deleted account leaves the entry, naming nobody.
    await db.delete(user).where(eq(user.id, world.worker.id));
    expect((await getTask(ctx, world.follower, ref)).history.entries[0]?.person).toMatchObject({
      userId: null,
      name: null,
    });
  });

  it('finds no task for whoever may not see the project, or while projects are off', async () => {
    expect(await read(world.outsider)).toBe('not_found');
    expect(await read(world.otherStaff)).toBe('not_found');
    expect(
      await getTask(ctx, world.worker, `${world.key}-2`).catch((error: unknown) =>
        error instanceof ServiceError ? error.code : error,
      ),
    ).toBe('not_found');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await read(world.staff)).toBe('not_found');
  });
});
