/**
 * @file Integration tests for files on a task's texts (decision 0089): a new
 * task, a comment and an edit take their writer's uploads (an edit that only
 * adds files changed the text), the page gives each text its files and the
 * Files card every file, whoever reads the project reads them, whoever works
 * on it removes any and a comment's author their own comment's, and Finance
 * on a project uploads though it writes no requests. The Files card lists
 * them in the history's order and links each to the chunk its text is in.
 * Nothing changes while
 * signed in as someone, in an archived project or while projects are off.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { requestAttachment, task, taskEntry, taskTextVersion } from '@/db/schema';

import {
  inSequence,
  saveSettings,
  signedInAs,
  staffActor,
  staffMemberOf,
  storeAttachment,
  storeProject,
  storeTask,
  storeTaskEntry,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { loadAttachment, uploadAttachment } from '../attachment-access';
import { ServiceError } from '../errors';
import { attachmentKey } from '../storage';
import { removeTaskAttachment, shownTaskFiles } from './attachments';
import { commentOnTask } from './comments';
import { createTask } from './create';
import { getTask } from './detail';
import { editTaskComment, editTaskDescription } from './edits';
import { ctx, db, storage, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id)).id;
  ref = `${world.key}-1`;
});

/**
 * A file someone uploaded, not sent yet.
 *
 * @param actor - Who uploaded it.
 * @returns Its ID.
 */
function upload(actor: Actor): Promise<string> {
  return storeAttachment(db, storage, { uploadedBy: actor.id });
}

/**
 * A file sent with one of the task's texts, as a text's claim leaves it.
 *
 * @param uploadedBy - Who uploaded it.
 * @param comment - The comment it's on; the description without one.
 * @returns Its ID.
 */
function sent(uploadedBy: Actor, comment: string | null = null): Promise<string> {
  return storeAttachment(db, storage, {
    uploadedBy: uploadedBy.id,
    taskId,
    taskEntryId: comment,
  });
}

/**
 * Where a file is now.
 *
 * @param id - The file.
 * @returns Its task and comment, and whether and by whom it was removed.
 */
async function fileRow(id: string) {
  const [row] = await db
    .select({
      taskId: requestAttachment.taskId,
      taskEntryId: requestAttachment.taskEntryId,
      removedBy: requestAttachment.removedBy,
      removed: requestAttachment.removedAt,
    })
    .from(requestAttachment)
    .where(eq(requestAttachment.id, id));
  return row;
}

/**
 * How a call ends.
 *
 * @param call - The call.
 * @returns `done`, or the service error's code.
 */
async function outcome(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
    return 'done';
  } catch (error) {
    if (error instanceof ServiceError) {
      return error.code;
    }
    throw error;
  }
}

describe('sending files with a task’s texts', () => {
  it('puts them on a new task’s description, on a comment, and on a text that’s edited', async () => {
    const onNew = await upload(world.staff);
    const { reference } = await createTask(ctx, world.staff, {
      project: world.key,
      title: 'Hero image',
      description: 'The new one.',
      priority: 'normal',
      due: '',
      attachments: [onNew],
    });
    const [created] = await db.select().from(task).where(eq(task.title, 'Hero image'));
    expect(await fileRow(onNew)).toMatchObject({ taskId: created?.id, taskEntryId: null });

    const onComment = await upload(world.follower);
    const { id: commentId } = await commentOnTask(ctx, world.follower, {
      task: reference,
      text: 'The old one, for comparison.',
      attachments: [onComment],
    });
    expect(await fileRow(onComment)).toMatchObject({ taskId: created?.id, taskEntryId: commentId });

    // An edit that only adds a file changed the text, and keeps no version: its words are the same.
    const onDescription = await upload(world.staff);
    expect(
      await editTaskDescription(ctx, world.staff, {
        task: reference,
        text: 'The new one.',
        edits: 0,
        attachments: [onDescription],
      }),
    ).toEqual({ changed: true });
    const onEdit = await upload(world.follower);
    expect(
      await editTaskComment(ctx, world.follower, {
        task: reference,
        comment: commentId,
        text: 'The old one, for comparison.',
        edits: 0,
        attachments: [onEdit],
      }),
    ).toEqual({ changed: true });
    expect(await fileRow(onDescription)).toMatchObject({ taskEntryId: null });
    expect(await fileRow(onEdit)).toMatchObject({ taskEntryId: commentId });
    expect(await db.select().from(taskTextVersion)).toEqual([]);
  });

  it('refuses a file that isn’t the writer’s own, and stores no comment', async () => {
    const someoneElses = await upload(world.staff);
    expect(
      await outcome(() =>
        commentOnTask(ctx, world.follower, {
          task: ref,
          text: 'Here.',
          attachments: [someoneElses],
        }),
      ),
    ).toBe('conflict');
    expect(await db.select().from(taskEntry).where(eq(taskEntry.taskId, taskId))).toEqual([]);
    expect(await fileRow(someoneElses)).toMatchObject({ taskId: null });
  });
});

describe('getTask, with files', () => {
  it('gives each text its files and the Files card every file there, with who may remove which', async () => {
    const onDescription = await sent(world.staff);
    const older = await storeTaskEntry(db, taskId, { authorId: world.follower.id });
    const newer = await storeTaskEntry(db, taskId, { authorId: world.worker.id });
    const followers = await sent(world.follower, older.id);
    const workers = await sent(world.worker, newer.id);
    const gone = await sent(world.worker, newer.id);
    await removeTaskAttachment(ctx, world.staff, { task: ref, attachment: gone });

    const asFollower = await getTask(ctx, world.follower, ref);
    expect(asFollower.description.attachments).toEqual([
      {
        id: onDescription,
        name: 'printer.log',
        size: 15,
        preview: false,
        mayRemove: false,
        removed: null,
      },
    ]);
    const comments = new Map(asFollower.history.entries.map((entry) => [entry.id, entry.body]));
    expect(comments.get(older.id)?.attachments).toMatchObject([
      { id: followers, mayRemove: true, removed: null },
    ]);
    expect(comments.get(newer.id)?.attachments).toMatchObject([
      { id: workers, mayRemove: false, removed: null },
      { id: gone, mayRemove: false, removed: { by: { name: expect.any(String), staff: true } } },
    ]);
    // The description's first, then the comments' newest first, without the removed one.
    expect(asFollower.files.map(({ id, comment }) => [id, comment?.id ?? null])).toEqual([
      [onDescription, null],
      [workers, newer.id],
      [followers, older.id],
    ]);

    const asStaff = await getTask(ctx, world.staff, ref);
    expect(asStaff.description.attachments?.[0]?.mayRemove).toBe(true);
    const signedIn = await getTask(ctx, signedInAs(world.staff, world.manager), ref);
    expect(signedIn.description.attachments?.[0]?.mayRemove).toBe(false);
  });

  it('leaves the files out of a text without any', async () => {
    expect((await getTask(ctx, world.follower, ref)).description.attachments).toBeUndefined();
  });
});

describe('removeTaskAttachment', () => {
  it('lets whoever works on the project remove any file, and a comment’s author their own comment’s', async () => {
    const followersComment = await storeTaskEntry(db, taskId, { authorId: world.follower.id });
    const financesComment = await storeTaskEntry(db, taskId, { authorId: world.finance.id });
    const cases: [string, Actor, string | null, string][] = [
      ['a staff member on it, a comment’s file', world.staff, followersComment.id, 'done'],
      ['someone at a company with Work access, the description’s', world.worker, null, 'done'],
      ['a comment’s author, their own comment’s', world.follower, followersComment.id, 'done'],
      ['Finance on it, their own comment’s', world.finance, financesComment.id, 'done'],
      ['a comment’s author, someone else’s', world.follower, financesComment.id, 'forbidden'],
      ['a comment’s author, the description’s', world.follower, null, 'forbidden'],
      ['Finance on it, the description’s', world.finance, null, 'forbidden'],
      ['a Watcher', world.watcher, null, 'forbidden'],
      ['a Manager who isn’t on it', world.manager, null, 'forbidden'],
      ['someone at a company without access', world.outsider, null, 'not_found'],
      ['a staff member who isn’t on it', world.otherStaff, null, 'not_found'],
    ];
    // One after another: each removes a file of its own.
    const results = await inSequence(cases, async ([name, actor, comment]) => {
      const file = await sent(world.staff, comment);
      return [
        name,
        await outcome(() => removeTaskAttachment(ctx, actor, { task: ref, attachment: file })),
      ];
    });
    expect(results).toEqual(cases.map(([name, , , expected]) => [name, expected]));
  });

  it('keeps the row as who removed it, deletes the file, and leaves the history alone', async () => {
    const file = await sent(world.staff);
    const before = await db.select().from(task).where(eq(task.id, taskId));

    expect(await removeTaskAttachment(ctx, world.worker, { task: ref, attachment: file })).toEqual({
      name: 'printer.log',
    });

    expect(await fileRow(file)).toMatchObject({ taskId, removedBy: world.worker.id });
    expect((await fileRow(file))?.removed).toBeInstanceOf(Date);
    expect(await storage.get(attachmentKey(file))).toBeNull();
    expect(await db.select().from(taskEntry)).toEqual([]);
    expect(await db.select().from(task).where(eq(task.id, taskId))).toEqual(before);
  });

  it('finds no file of another task, a removed one, or an ID that isn’t one', async () => {
    const other = await storeTask(db, world.project.id);
    const elsewhere = await storeAttachment(db, storage, {
      uploadedBy: world.staff.id,
      taskId: other.id,
    });
    const removed = await sent(world.staff);
    await removeTaskAttachment(ctx, world.staff, { task: ref, attachment: removed });

    expect(
      await inSequence([elsewhere, removed, 'not-an-id'], (attachment) =>
        outcome(() => removeTaskAttachment(ctx, world.staff, { task: ref, attachment })),
      ),
    ).toEqual(['not_found', 'not_found', 'not_found']);
  });

  it('refuses while signed in as someone, in an archived project and while projects are off', async () => {
    const file = await sent(world.worker);
    expect(
      await outcome(() =>
        removeTaskAttachment(ctx, signedInAs(world.worker, world.manager), {
          task: ref,
          attachment: file,
        }),
      ),
    ).toBe('signed_in_as');

    const archived = await storeTaskProject({ archived: true });
    const archivedTask = await storeTask(db, archived.project.id);
    const inArchived = await storeAttachment(db, storage, {
      uploadedBy: archived.staff.id,
      taskId: archivedTask.id,
    });
    expect(
      await outcome(() =>
        removeTaskAttachment(ctx, archived.staff, {
          task: `${archived.key}-1`,
          attachment: inArchived,
        }),
      ),
    ).toBe('invalid');

    await saveSettings(db, { 'projects.enabled': false });
    expect(
      await outcome(() => removeTaskAttachment(ctx, world.worker, { task: ref, attachment: file })),
    ).toBe('not_found');
    expect(await fileRow(file)).toMatchObject({ removed: null });
  });
});

describe('reading a task’s file', () => {
  it('is for whoever reads the project, and nobody while projects are off', async () => {
    const comment = await storeTaskEntry(db, taskId, { authorId: world.worker.id });
    const file = await sent(world.worker, comment.id);
    /**
     * Whether someone gets the file.
     *
     * @param actor - The reader.
     * @returns Whether they do.
     */
    const reads = async (actor: Actor) => (await loadAttachment(ctx, actor, file)) !== null;

    expect(
      await inSequence([world.watcher, world.follower, world.finance, world.manager], reads),
    ).toEqual([true, true, true, true]);
    expect(await reads(world.outsider)).toBe(false);
    expect(await reads(world.otherStaff)).toBe(false);
    // Read-only work: someone signed in as a reader reads what they read.
    expect(await reads(signedInAs(world.follower, world.manager))).toBe(true);

    await saveSettings(db, { 'projects.enabled': false });
    expect(await reads(world.worker)).toBe(false);
  });

  it('is nobody’s once it’s removed', async () => {
    const file = await sent(world.worker);
    await removeTaskAttachment(ctx, world.worker, { task: ref, attachment: file });
    expect(await loadAttachment(ctx, world.worker, file)).toBeNull();
  });
});

describe('uploading for a task', () => {
  /**
   * How uploading a small file ends for someone.
   *
   * @param actor - Who uploads.
   * @returns `done`, or the service error's code.
   */
  const uploads = (actor: Actor) =>
    outcome(() =>
      uploadAttachment(ctx, actor, {
        name: 'notes.txt',
        size: 5,
        /**
         * Reads the file's bytes.
         *
         * @returns The bytes.
         */
        read: async () => new TextEncoder().encode('notes'),
      }),
    );

  beforeEach(async () => {
    await saveSettings(db, { 'attachments.enabled': true });
  });

  it('is for whoever comments in a project, Finance on one too, and nobody else of them', async () => {
    expect(await uploads(world.finance)).toBe('done');
    expect(await uploads(await staffActor(db, 'finance'))).toBe('forbidden');
    // A Watcher neither raises requests nor comments on tasks.
    expect(await uploads(world.watcher)).toBe('forbidden');
  });

  it('is nobody’s for tasks while projects are off', async () => {
    await saveSettings(db, { 'projects.enabled': false });
    expect(await uploads(world.finance)).toBe('forbidden');
  });

  it('counts no archived project', async () => {
    const archived = await storeProject(db, { archivedAt: new Date() });
    expect(await uploads(await staffMemberOf(db, archived.id, 'finance'))).toBe('forbidden');
  });
});

describe('shownTaskFiles', () => {
  /** A file's row as `loadTaskFiles` gives it. */
  type Row = Parameters<typeof shownTaskFiles>[0][number];

  /**
   * A row of a file that isn't removed.
   *
   * @param name - The file's name.
   * @param comment - The comment it's on, with its place in the history, or `null` for the description.
   * @param comment.id - The comment's ID.
   * @param comment.place - Its place in the history (1 for the newest entry).
   * @returns The row.
   */
  const row = (name: string, comment: { id: string; place: number } | null): Row => ({
    id: `${name}-id`,
    commentId: comment?.id ?? null,
    name,
    size: 1,
    preview: null,
    removedAt: null,
    removedBy: null,
    commentAt: comment ? new Date('2026-12-17T10:00:00Z') : null,
    // Typed as a number, though the description's file has no place: it's never read for one.
    commentPlace: comment?.place ?? 0,
    commentAuthor: comment ? { id: world.worker.id, name: 'Worker', platformRole: null } : null,
  });

  it('lists the description’s files first, then the comments’ in the history’s order, each linked to its chunk', () => {
    const { files } = shownTaskFiles(
      [
        row('old.txt', { id: 'comment-old', place: 51 }),
        row('brief.txt', null),
        row('new.txt', { id: 'comment-new', place: 1 }),
        row('ancient.txt', { id: 'comment-ancient', place: 1000 }),
        row('new-too.txt', { id: 'comment-new', place: 1 }),
      ],
      {
        actor: world.worker,
        permissions: new Set(['project:view', 'project:comment', 'project:work']),
        changes: true,
        /**
         * Names someone by name only.
         *
         * @param person - Who.
         * @returns Them as the page names them.
         */
        person: (person) => ({
          name: person.name ?? '',
          staff: false,
          isViewer: false,
          picture: null,
          userId: null,
        }),
      },
      { chunk: 50, maxEarlier: 3 },
    );

    expect(files.map((file) => [file.name, file.comment?.earlier ?? null])).toEqual([
      ['brief.txt', null],
      ['new.txt', 0],
      ['new-too.txt', 0],
      // The 51st entry is in the first earlier chunk; one past every chunk the page adds opens
      // the most it adds.
      ['old.txt', 1],
      ['ancient.txt', 3],
    ]);
  });
});
