/**
 * @file Integration tests for editing a task's texts (decision 0088): each
 * edit keeps the text it replaced as a version and notes when the text was
 * edited, without an entry or a move of the last activity; an edit that
 * crossed another is refused; a description is edited by whoever works on
 * the project and a comment only by its author while they may still
 * comment; and neither while the task is done or cancelled.
 */
import { and, asc, eq, isNull } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { membership, projectCompany, task, taskEntry, taskTextVersion } from '@/db/schema';

import { storeTask, storeTaskEntry } from '../../../tests/integration/helpers';
import { ServiceError } from '../errors';
import { editTaskComment, editTaskDescription } from './edits';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

/** When the task was last active, before any edit. */
const LAST_ACTIVE = new Date('2026-12-01T09:00:00Z');

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (
    await storeTask(db, world.project.id, {
      description: 'The old one.',
      lastActivityAt: LAST_ACTIVE,
    })
  ).id;
  ref = `${world.key}-1`;
});

/**
 * How an edit ends.
 *
 * @param run - The edit.
 * @returns What it returned, or the service error's code and message.
 */
async function outcome(run: () => Promise<unknown>): Promise<unknown> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

/**
 * Reads the versions of a text, oldest first.
 *
 * @param entryId - The comment, or `null` for the description.
 * @returns Each version's text and who replaced it.
 */
async function versionsOf(entryId: string | null) {
  return db
    .select({ body: taskTextVersion.body, editedBy: taskTextVersion.editedBy })
    .from(taskTextVersion)
    .where(
      and(
        eq(taskTextVersion.taskId, taskId),
        entryId === null ? isNull(taskTextVersion.entryId) : eq(taskTextVersion.entryId, entryId),
      ),
    )
    .orderBy(asc(taskTextVersion.id));
}

describe('editTaskDescription', () => {
  it('keeps the text it replaced, and notes the edit without moving the last activity', async () => {
    expect(
      await editTaskDescription(ctx, world.worker, { task: ref, text: 'The new one.', edits: 0 }),
    ).toEqual({ changed: true });
    expect(
      await editTaskDescription(ctx, world.staff, {
        task: ref,
        text: `The newest, see [Ann](${ctx.baseUrl}/admin/users/1).`,
        edits: 1,
      }),
    ).toEqual({ changed: true });
    const [after] = await db.select().from(task).where(eq(task.id, taskId));
    expect(after).toMatchObject({
      description: 'The newest, see Ann.',
      descriptionFormat: 'markdown',
      lastActivityAt: LAST_ACTIVE,
    });
    expect(after?.descriptionEditedAt).toBeInstanceOf(Date);
    expect(await versionsOf(null)).toEqual([
      { body: 'The old one.', editedBy: world.worker.id },
      { body: 'The new one.', editedBy: world.staff.id },
    ]);
    expect(await db.select().from(taskEntry).where(eq(taskEntry.taskId, taskId))).toEqual([]);
  });

  it('leaves an unchanged text as it was, and refuses an edit that crossed another', async () => {
    expect(
      await editTaskDescription(ctx, world.worker, { task: ref, text: 'The old one.', edits: 0 }),
    ).toEqual({ changed: false });
    await editTaskDescription(ctx, world.staff, { task: ref, text: 'Theirs.', edits: 0 });
    expect(
      await outcome(() =>
        editTaskDescription(ctx, world.worker, { task: ref, text: 'Mine.', edits: 0 }),
      ),
    ).toBe('conflict: errors.tasks.textChanged');
    expect(await versionsOf(null)).toHaveLength(1);
  });

  it('may empty the description, and lets only whoever works on the project edit it', async () => {
    expect(
      await outcome(() =>
        editTaskDescription(ctx, world.follower, { task: ref, text: 'No.', edits: 0 }),
      ),
    ).toBe('forbidden: errors.forbidden');
    expect(await editTaskDescription(ctx, world.worker, { task: ref, text: '', edits: 0 })).toEqual(
      { changed: true },
    );
  });

  it('refuses an edit while the task is done or cancelled', async () => {
    /**
     * The worker's edit of the description.
     *
     * @returns What the edit did.
     */
    const edit = () =>
      editTaskDescription(ctx, world.worker, { task: ref, text: 'Later.', edits: 0 });
    await db.update(task).set({ status: 'done' }).where(eq(task.id, taskId));
    expect(await outcome(edit)).toBe('invalid: errors.tasks.closedNoEdit');
    await db.update(task).set({ status: 'cancelled' }).where(eq(task.id, taskId));
    expect(await outcome(edit)).toBe('invalid: errors.tasks.closedNoEdit');
    expect(await versionsOf(null)).toEqual([]);
  });
});

describe('editTaskComment', () => {
  it("lets the comment's author edit it, keeping the text it replaced", async () => {
    const comment = await storeTaskEntry(db, taskId, { authorId: world.follower.id });
    expect(
      await editTaskComment(ctx, world.follower, {
        task: ref,
        comment: comment.id,
        text: 'Looks great.',
        edits: 0,
      }),
    ).toEqual({ changed: true });
    const [after] = await db.select().from(taskEntry).where(eq(taskEntry.id, comment.id));
    expect(after?.body).toBe('Looks great.');
    expect(after?.editedAt).toBeInstanceOf(Date);
    expect(await versionsOf(comment.id)).toEqual([
      { body: 'Looks good.', editedBy: world.follower.id },
    ]);
    expect((await db.select().from(task).where(eq(task.id, taskId)))[0]?.lastActivityAt).toEqual(
      LAST_ACTIVE,
    );
  });

  it("refuses someone else's comment, a change entry and another task's comment", async () => {
    const theirs = await storeTaskEntry(db, taskId, { authorId: world.worker.id });
    const change = await storeTaskEntry(db, taskId, {
      kind: 'status',
      body: null,
      fromValue: 'todo',
      toValue: 'done',
      authorId: world.staff.id,
    });
    const other = await storeTask(db, world.project.id);
    const elsewhere = await storeTaskEntry(db, other.id, { authorId: world.staff.id });
    /**
     * The staff member's edit of a comment.
     *
     * @param comment - The comment's ID.
     * @returns The edit, to run.
     */
    const edit = (comment: string) => () =>
      editTaskComment(ctx, world.staff, { task: ref, comment, text: 'Mine now.', edits: 0 });
    expect(await outcome(edit(theirs.id))).toBe('forbidden: errors.forbidden');
    expect(await outcome(edit(change.id))).toBe('not_found: errors.notFound');
    expect(await outcome(edit(elsewhere.id))).toBe('not_found: errors.notFound');
    expect(await outcome(edit('not-an-id'))).toBe('not_found: errors.notFound');
  });

  it('refuses the author once they may no longer comment, and while the task is done', async () => {
    const comment = await storeTaskEntry(db, taskId, { authorId: world.follower.id });
    /**
     * The author's edit of their comment.
     *
     * @returns What the edit did.
     */
    const edit = () =>
      editTaskComment(ctx, world.follower, {
        task: ref,
        comment: comment.id,
        text: 'Changed my mind.',
        edits: 0,
      });
    await db.update(task).set({ status: 'done' }).where(eq(task.id, taskId));
    expect(await outcome(edit)).toBe('invalid: errors.tasks.closedNoEdit');
    await db.update(task).set({ status: 'in_review' }).where(eq(task.id, taskId));
    // A Watcher only reads the project.
    await db
      .update(membership)
      .set({ role: 'watcher' })
      .where(eq(membership.userId, world.follower.id));
    expect(await outcome(edit)).toBe('forbidden: errors.forbidden');
    await db.delete(projectCompany).where(eq(projectCompany.companyId, world.followCompanyId));
    expect(await outcome(edit)).toBe('not_found: errors.notFound');
  });
});
