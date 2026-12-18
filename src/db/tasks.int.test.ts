/**
 * @file Tests for what the database itself guarantees about tasks
 * (decision 0088): an `assignees` entry names who was assigned or removed
 * and nothing else does, someone has each role on a task once, a task isn't
 * its own parent, only `subtasks` and `parent` entries name another task, a
 * checklist holds each place once and only a ticked item says who ticked it,
 * and what outlives an account and what goes with it. Also its files (decision
 * 0089): on a task's text or a request's, never both, and gone with the
 * task or the comment. And what emails about tasks need (decision 0091): a
 * due-date reminder noted once per person, kind and due date, and a link in
 * an email that opens a request or a task, exactly one.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  createCompany,
  createUser,
  setupTestContext,
  storeProject,
  storeRequest,
  storeTask,
  storeTaskEntry,
} from '../../tests/integration/helpers';
import {
  requestAttachment,
  requestSignInLink,
  task,
  taskChecklistItem,
  taskEntry,
  taskMention,
  taskParticipant,
  taskReminder,
  user,
} from './schema';

const { db } = setupTestContext();

let projectId: string;
let taskId: string;
let authorId: string;
let personId: string;

beforeEach(async () => {
  const project = await storeProject(db);
  projectId = project.id;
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

describe('a task’s file', () => {
  /**
   * Stores a file's row directly, as a finished upload.
   *
   * @param values - Where it is, and what else differs.
   * @returns The insert.
   */
  function storeFile(values: Partial<typeof requestAttachment.$inferInsert>) {
    return db.insert(requestAttachment).values({
      name: 'hero.png',
      contentType: 'image/png',
      size: 1,
      uploadedAt: new Date(),
      ...values,
    });
  }

  it('is on a task’s text or a request’s, never both', async () => {
    const requestId = (await storeRequest(db, (await createCompany(db)).id)).id;
    const comment = await storeTaskEntry(db, taskId, { authorId });

    await storeFile({ taskId });
    await storeFile({ taskId, taskEntryId: comment.id });
    await expect(storeFile({ taskId, requestId })).rejects.toThrow();
    await expect(storeFile({ taskEntryId: comment.id })).rejects.toThrow();
  });

  it('is sent only once stored, and removed only once sent', async () => {
    await storeFile({ taskId, removedAt: new Date() });
    await expect(storeFile({ taskId, uploadedAt: null })).rejects.toThrow();
    await expect(storeFile({ removedAt: new Date() })).rejects.toThrow();
  });

  it('goes with its comment and with its task, and a request’s stays', async () => {
    const requestId = (await storeRequest(db, (await createCompany(db)).id)).id;
    const comment = await storeTaskEntry(db, taskId, { authorId });
    await storeFile({ taskId });
    await storeFile({ taskId, taskEntryId: comment.id });
    await storeFile({ requestId });

    await db.delete(taskEntry).where(eq(taskEntry.id, comment.id));
    expect(
      await db
        .select({ taskEntryId: requestAttachment.taskEntryId })
        .from(requestAttachment)
        .where(eq(requestAttachment.taskId, taskId)),
    ).toEqual([{ taskEntryId: null }]);

    await db.delete(task).where(eq(task.id, taskId));
    expect(
      await db.select({ requestId: requestAttachment.requestId }).from(requestAttachment),
    ).toEqual([{ requestId }]);
  });
});

describe('a subtask', () => {
  it('points at its parent, and a task is never its own', async () => {
    const subtask = await storeTask(db, projectId, { parentId: taskId });
    expect(subtask.parentId).toBe(taskId);

    await expect(
      db.update(task).set({ parentId: taskId }).where(eq(task.id, taskId)),
    ).rejects.toThrow();
  });
});

describe('an entry about another task', () => {
  it('names the subtask or the parent, added or removed', async () => {
    const other = await storeTask(db, projectId);
    await storeTaskEntry(db, taskId, {
      kind: 'subtasks',
      body: null,
      authorId,
      otherTaskId: other.id,
      toValue: 'added',
    });
    await storeTaskEntry(db, other.id, {
      kind: 'parent',
      body: null,
      authorId,
      otherTaskId: taskId,
      toValue: 'removed',
    });

    expect(
      await db
        .select({ kind: taskEntry.kind, other: taskEntry.otherTaskId, to: taskEntry.toValue })
        .from(taskEntry)
        .orderBy(taskEntry.id),
    ).toEqual([
      { kind: 'subtasks', other: other.id, to: 'added' },
      { kind: 'parent', other: taskId, to: 'removed' },
    ]);
  });

  it.each([
    ['without saying what happened', { toValue: null }],
    ['with an assignment', { toValue: 'assigned' }],
    ['with a value it replaced', { fromValue: 'added', toValue: 'removed' }],
  ])('is refused %s', async (_name, values) => {
    const other = await storeTask(db, projectId);
    await expect(
      storeTaskEntry(db, taskId, {
        kind: 'subtasks',
        body: null,
        otherTaskId: other.id,
        ...values,
      }),
    ).rejects.toThrow();
  });

  it('is the only kind that names another task', async () => {
    const other = await storeTask(db, projectId);
    await expect(storeTaskEntry(db, taskId, { otherTaskId: other.id })).rejects.toThrow();
    await expect(
      storeTaskEntry(db, taskId, {
        kind: 'assignees',
        body: null,
        personId,
        toValue: 'assigned',
        otherTaskId: other.id,
      }),
    ).rejects.toThrow();
  });
});

describe('the task_checklist_item table', () => {
  it('holds each place in a task once', async () => {
    await db.insert(taskChecklistItem).values({ taskId, position: 1, text: 'Write the copy' });
    await expect(
      db.insert(taskChecklistItem).values({ taskId, position: 1, text: 'Pick the photos' }),
    ).rejects.toThrow();
  });

  it('says who ticked an item only when it’s ticked', async () => {
    await expect(
      db
        .insert(taskChecklistItem)
        .values({ taskId, position: 1, text: 'Write the copy', checkedBy: personId }),
    ).rejects.toThrow();
  });

  it('forgets a deleted account and goes with the task', async () => {
    await db.insert(taskChecklistItem).values({
      taskId,
      position: 1,
      text: 'Write the copy',
      checkedAt: new Date(),
      checkedBy: personId,
      createdBy: personId,
    });

    await db.delete(user).where(eq(user.id, personId));
    const [item] = await db.select().from(taskChecklistItem);
    expect(item).toMatchObject({ checkedBy: null, createdBy: null });
    expect(item?.checkedAt).not.toBeNull();

    await db.delete(task).where(eq(task.id, taskId));
    expect(await db.select().from(taskChecklistItem)).toEqual([]);
  });
});

describe('the task_reminder table', () => {
  it('notes each reminder once per person, kind and due date', async () => {
    const reminder = { taskId, userId: personId, kind: 'due_soon' as const, dueOn: '2026-12-18' };
    await db.insert(taskReminder).values(reminder);
    await expect(db.insert(taskReminder).values(reminder)).rejects.toThrow();

    // Another kind, or a moved due date, is another reminder.
    await db.insert(taskReminder).values({ ...reminder, kind: 'overdue' });
    await db.insert(taskReminder).values({ ...reminder, dueOn: '2026-12-21' });
    expect(await db.select().from(taskReminder)).toHaveLength(3);
  });

  it('goes with the task and with the person', async () => {
    await db
      .insert(taskReminder)
      .values({ taskId, userId: personId, kind: 'overdue', dueOn: '2026-12-18' });
    await db.delete(user).where(eq(user.id, personId));
    expect(await db.select().from(taskReminder)).toEqual([]);

    await db
      .insert(taskReminder)
      .values({ taskId, userId: authorId, kind: 'overdue', dueOn: '2026-12-18' });
    await db.delete(task).where(eq(task.id, taskId));
    expect(await db.select().from(taskReminder)).toEqual([]);
  });
});

describe('a sign-in link for a task', () => {
  /**
   * Stores a link with the given targets.
   *
   * @param targets - What it opens.
   * @param targets.requestId - A request.
   * @param targets.taskId - A task.
   * @returns The insert.
   */
  const storeLink = (targets: { requestId?: string; taskId?: string }) =>
    db.insert(requestSignInLink).values({
      userId: personId,
      tokenHash: `hash-${crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() + 60_000),
      ...targets,
    });

  it('opens a request or a task, exactly one', async () => {
    const requestId = (await storeRequest(db, (await createCompany(db)).id)).id;

    await storeLink({ taskId });
    await storeLink({ requestId });
    await expect(storeLink({})).rejects.toThrow();
    await expect(storeLink({ requestId, taskId })).rejects.toThrow();
  });

  it('goes with its task', async () => {
    await storeLink({ taskId });
    await db.delete(task).where(eq(task.id, taskId));
    expect(await db.select().from(requestSignInLink)).toEqual([]);
  });
});
