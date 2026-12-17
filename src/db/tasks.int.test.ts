/**
 * @file Tests for what the database itself guarantees about the people on a
 * task (decision 0088): an `assignees` entry names who was assigned or
 * removed and nothing else does, someone has each role on a task once, and
 * what outlives an account and what goes with it.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  createUser,
  setupTestContext,
  storeProject,
  storeTask,
  storeTaskEntry,
} from '../../tests/integration/helpers';
import { task, taskEntry, taskMention, taskParticipant, user } from './schema';

const { db } = setupTestContext();

let taskId: string;
let authorId: string;
let personId: string;

beforeEach(async () => {
  const project = await storeProject(db);
  taskId = (await storeTask(db, project.id)).id;
  authorId = await createUser(db, 'lead@adiutor.test');
  personId = await createUser(db, 'pat@adiutor.test');
});

describe('an assignees entry', () => {
  it('names the person assigned or removed, and outlives their account without their ID', async () => {
    await storeTaskEntry(db, taskId, {
      kind: 'assignees',
      body: null,
      authorId,
      personId,
      toValue: 'assigned',
    });
    await storeTaskEntry(db, taskId, {
      kind: 'assignees',
      body: null,
      authorId,
      personId,
      toValue: 'unassigned',
    });

    await db.delete(user).where(eq(user.id, personId));

    const entries = await db
      .select({ personId: taskEntry.personId, to: taskEntry.toValue })
      .from(taskEntry)
      .orderBy(taskEntry.id);
    expect(entries).toEqual([
      { personId: null, to: 'assigned' },
      { personId: null, to: 'unassigned' },
    ]);
  });

  it.each([
    ['without saying what happened', { toValue: null }],
    ['with another change', { toValue: 'subscribed' }],
    ['with a value it replaced', { fromValue: 'assigned', toValue: 'unassigned' }],
    ['with a text', { toValue: 'assigned', body: 'Assigned.' }],
  ])('is refused %s', async (_name, values) => {
    await expect(
      storeTaskEntry(db, taskId, { kind: 'assignees', body: null, personId, ...values }),
    ).rejects.toThrow();
  });

  it('is the only kind about a person', async () => {
    await expect(storeTaskEntry(db, taskId, { personId })).rejects.toThrow();
    await expect(
      storeTaskEntry(db, taskId, {
        kind: 'status',
        body: null,
        fromValue: 'todo',
        toValue: 'done',
        personId,
      }),
    ).rejects.toThrow();
  });
});

describe('the task_participant table', () => {
  it('holds each role once per person, both roles side by side', async () => {
    await db.insert(taskParticipant).values([
      { taskId, userId: personId, role: 'assignee' },
      { taskId, userId: personId, role: 'subscriber' },
    ]);
    await expect(
      db.insert(taskParticipant).values({ taskId, userId: personId, role: 'subscriber' }),
    ).rejects.toThrow();
    await expect(
      db
        .insert(taskParticipant)
        .values({ taskId, userId: authorId, role: 'watcher' as 'assignee' }),
    ).rejects.toThrow();
  });

  it('goes with the account and with the task', async () => {
    await db.insert(taskParticipant).values([
      { taskId, userId: personId, role: 'assignee' },
      { taskId, userId: authorId, role: 'subscriber' },
    ]);

    await db.delete(user).where(eq(user.id, personId));
    expect(await db.select({ userId: taskParticipant.userId }).from(taskParticipant)).toEqual([
      { userId: authorId },
    ]);

    await db.delete(task).where(eq(task.id, taskId));
    expect(await db.select().from(taskParticipant)).toEqual([]);
  });
});

describe('the task_mention table', () => {
  it('forgets a deleted account and goes with its comment', async () => {
    const comment = await storeTaskEntry(db, taskId, { authorId });
    await db.insert(taskMention).values([
      { taskId, userId: personId },
      { taskId, entryId: comment.id, userId: personId },
    ]);

    await db.delete(user).where(eq(user.id, personId));
    expect(
      await db
        .select({ entryId: taskMention.entryId, userId: taskMention.userId })
        .from(taskMention)
        .orderBy(taskMention.id),
    ).toEqual([
      { entryId: null, userId: null },
      { entryId: comment.id, userId: null },
    ]);

    await db.delete(taskEntry).where(eq(taskEntry.id, comment.id));
    expect(await db.select({ entryId: taskMention.entryId }).from(taskMention)).toEqual([
      { entryId: null },
    ]);
  });
});
