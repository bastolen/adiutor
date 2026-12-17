/**
 * @file Files on a task's texts (decision 0089): who may upload one for a
 * task, who reads one, removing one, and the files a task's page shows. A
 * task's files share the attachments of requests (`src/server/attachments/`):
 * one upload, the previews, the viewer and `/attachments/<id>`. What's the
 * task's own is who may do what, which comes from its project's permissions:
 * whoever reads the project reads every file on its tasks, whoever writes a
 * text attaches files to it (`claimAttachments`, in the text's transaction),
 * whoever works on the project removes any of them, and a comment's author
 * their own comment's (`mayRemoveTaskFile`). Like everything about tasks,
 * nothing here changes while a staff member is signed in as someone: a
 * file uploaded then can't be sent with a task's text, whose service
 * refuses.
 */
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { DatabaseOrTransaction } from '@/db';
import { requestAttachment, taskEntry, user } from '@/db/schema';
import type { ProjectPermission } from '@/lib/authz/projects';
import { mayRemoveTaskFile } from '@/lib/tasks';
import { idSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import { deleteRemovedFile } from '../attachments';
import type { ServiceContext } from '../context';
import { forbiddenError, notFoundError, ServiceError } from '../errors';
import { commentsInAnyProject, readProjectsEnabled } from '../projects';
import { getTaskAccessById } from './access';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import type { PersonRow, TaskPerson } from './detail';

/** Who removed a file, as the files' query joins their account. */
const remover = alias(user, 'file_remover');

/** Who wrote the comment a file is on, as the files' query joins their account. */
const commentAuthor = alias(user, 'file_comment_author');

/**
 * A file on a task's text, as its readers get it with the text: to open
 * from `/attachments/<id>`, with its preview at `/attachments/<id>/preview`
 * when it has one, or, once it's removed, who removed it and when. Never who
 * uploaded it: that's the text's author, or whoever added it while editing.
 */
export interface TaskAttachmentView {
  /** Its ID, which its addresses hold. */
  id: string;
  /** Its name. */
  name: string;
  /** Its size in bytes. */
  size: number;
  /** Whether it has a preview, which its tile shows (none once it's removed). */
  preview: boolean;
  /** Whether the reader may remove it now (`mayRemoveTaskFile`); `false` once it's removed. */
  mayRemove: boolean;
  /** Who removed it and when, once it's removed (its file is gone then); `null` while it's there. */
  removed: { by: TaskPerson; at: Date } | null;
}

/**
 * A file on a task, as its reader gets it in the list of every file (the
 * Files card, the viewer): to open from `/attachments/<id>`, and the text it
 * was sent with.
 */
export interface TaskFileView {
  /** Its ID, which its addresses hold. */
  id: string;
  /** Its name. */
  name: string;
  /** Its size in bytes. */
  size: number;
  /** Whether it has a preview. */
  preview: boolean;
  /**
   * The comment it was sent with, by the comment's author and when it was
   * written: where it was sent, not who uploaded it, and how many earlier
   * chunks of the history the page adds to show it (`?earlier=`, at most as
   * many as it adds). `null` for the description's files.
   */
  comment: { id: string; author: TaskPerson; at: Date; earlier: number } | null;
}

/**
 * Whether someone may upload a file for a task's text: they may comment in
 * a project now (`project:comment`, which whoever works on one has too), and
 * projects are on. Each text's service checks its own permission when it
 * claims the file, which a staff member signed in as them never may.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether they may.
 */
export async function mayAttachToTasks(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  return (await readProjectsEnabled(ctx.db)) && commentsInAnyProject(ctx.db, actor);
}

/**
 * Whether someone may read a file on a task's text: whoever reads the
 * task's project does (`project:view`), every text of the task alike. A
 * task they can't see, and every task while projects are off, reads as no.
 *
 * @param db - The database.
 * @param actor - The reader.
 * @param text - The text the file is on.
 * @param text.taskId - Its task.
 * @returns Whether they may read it.
 */
export async function mayReadTaskFile(
  db: DatabaseOrTransaction,
  actor: Actor,
  text: { taskId: string },
): Promise<boolean> {
  try {
    await getTaskAccessById(db, actor, text.taskId);
    return true;
  } catch (error) {
    if (error instanceof ServiceError && error.code === 'not_found') {
      return false;
    }
    throw error;
  }
}

/**
 * Removes a file from a task's text: whoever works on the project removes
 * any, and a comment's author their own comment's, in any status
 * (`mayRemoveTaskFile`). Its row stays as the mark that says who removed it
 * and when, and its file is deleted once that's saved. Nobody is told, and
 * the task's last activity doesn't move: it tidies what's there. The task's
 * row is locked first, so a removal takes turns with whatever else changes
 * the task's files.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:comment` in the task's project, and
 *   `project:work` for a file that isn't on a comment of their own.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @param input.attachment - The file's ID.
 * @returns The removed file's name.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the task or the
 *   file isn't one of its own that isn't removed yet, `forbidden` for a file that isn't theirs to
 *   remove, `invalid` while the project is archived, `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 */
export async function removeTaskAttachment(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; attachment: string },
): Promise<{ name: string }> {
  const access = await taskToChange(ctx, actor, input.task, 'project:comment');
  const id = idSchema.safeParse(input.attachment);
  if (!id.success) {
    throw notFoundError();
  }
  await assertTaskChangeLimit(ctx, actor);
  const removed = await changeTask(ctx, actor, access, 'project:comment', async (tx, locked) => {
    const [file] = await tx
      .select({
        id: requestAttachment.id,
        name: requestAttachment.name,
        authorId: taskEntry.authorId,
      })
      .from(requestAttachment)
      // A comment of this task only: whose comment it is decides who may remove its files.
      .leftJoin(
        taskEntry,
        and(eq(taskEntry.id, requestAttachment.taskEntryId), eq(taskEntry.taskId, locked.task.id)),
      )
      .where(
        and(
          eq(requestAttachment.id, id.data),
          eq(requestAttachment.taskId, locked.task.id),
          isNull(requestAttachment.removedAt),
        ),
      );
    if (!file) {
      throw notFoundError();
    }
    if (
      !mayRemoveTaskFile(locked.permissions, file.authorId !== null && file.authorId === actor.id)
    ) {
      throw forbiddenError();
    }
    await tx
      .update(requestAttachment)
      .set({ removedAt: TASK_CHANGE_MOMENT, removedBy: actor.id })
      .where(eq(requestAttachment.id, file.id));
    return file;
  });
  // Once the removal is saved, so a file is never gone while its tile still links to it.
  await deleteRemovedFile(ctx, removed.id);
  return { name: removed.name };
}

/**
 * The rows of every file on a task, removed ones too, oldest first, with
 * who removed them, the comment each is on and that comment's place in the
 * history (1 for the newest entry, as the page reads it).
 *
 * @param db - The database.
 * @param taskId - The task.
 * @returns The rows.
 */
export async function loadTaskFiles(db: DatabaseOrTransaction, taskId: string) {
  const placed = db
    .select({
      id: taskEntry.id,
      place:
        sql<number>`(row_number() over (order by ${desc(taskEntry.createdAt)}, ${desc(taskEntry.id)}))::int`.as(
          'place',
        ),
    })
    .from(taskEntry)
    .where(eq(taskEntry.taskId, taskId))
    .as('placed');
  return db
    .select({
      id: requestAttachment.id,
      commentId: requestAttachment.taskEntryId,
      name: requestAttachment.name,
      size: requestAttachment.size,
      preview: requestAttachment.preview,
      removedAt: requestAttachment.removedAt,
      removedBy: { id: remover.id, name: remover.name, platformRole: remover.platformRole },
      commentAt: taskEntry.createdAt,
      commentPlace: placed.place,
      commentAuthor: {
        id: commentAuthor.id,
        name: commentAuthor.name,
        platformRole: commentAuthor.platformRole,
      },
    })
    .from(requestAttachment)
    .leftJoin(remover, eq(remover.id, requestAttachment.removedBy))
    .leftJoin(taskEntry, eq(taskEntry.id, requestAttachment.taskEntryId))
    .leftJoin(commentAuthor, eq(commentAuthor.id, taskEntry.authorId))
    .leftJoin(placed, eq(placed.id, requestAttachment.taskEntryId))
    .where(eq(requestAttachment.taskId, taskId))
    .orderBy(asc(requestAttachment.createdAt), asc(requestAttachment.id));
}

/** A task's files' rows, as {@link loadTaskFiles} loads them. */
type TaskFileRow = Awaited<ReturnType<typeof loadTaskFiles>>[number];

/** No one, for a row whose account is gone. */
const NOBODY: PersonRow = { id: null, name: null, platformRole: null };

/**
 * A task's files as its reader gets them: each text's own, oldest first,
 * under the comment's ID (`null` for the description), and the list of
 * every file that isn't removed, the description's first, then each
 * comment's in the order the history reads (newest first), each text's
 * oldest first.
 *
 * @param rows - The task's files ({@link loadTaskFiles}), oldest first.
 * @param reader - Who reads them.
 * @param reader.actor - The reader.
 * @param reader.permissions - What they may do in the project.
 * @param reader.changes - Whether they may change anything now (not while signed in as someone).
 * @param reader.person - How the page names someone.
 * @param history - How the page shows the history.
 * @param history.chunk - How many entries it shows at a time (`TASK_HISTORY_CHUNK`).
 * @param history.maxEarlier - The most earlier chunks it adds (`MAX_EARLIER_TASK_CHUNKS`).
 * @returns The files, by text and in one list.
 */
export function shownTaskFiles(
  rows: readonly TaskFileRow[],
  reader: {
    actor: Actor;
    permissions: ReadonlySet<ProjectPermission>;
    changes: boolean;
    person: (row: PersonRow) => TaskPerson;
  },
  history: { chunk: number; maxEarlier: number },
): { byText: Map<string | null, TaskAttachmentView[]>; files: TaskFileView[] } {
  const byText = new Map<string | null, TaskAttachmentView[]>();
  // Each file with its text's place in the history (0 for the description).
  const files: { file: TaskFileView; place: number }[] = [];
  rows.forEach((row) => {
    const ownComment = row.commentAuthor?.id === reader.actor.id;
    const there = row.removedAt === null;
    byText.set(row.commentId, [
      ...(byText.get(row.commentId) ?? []),
      {
        id: row.id,
        name: row.name,
        size: row.size,
        preview: there && row.preview === 'drawn',
        mayRemove: there && reader.changes && mayRemoveTaskFile(reader.permissions, ownComment),
        removed:
          row.removedAt === null
            ? null
            : { by: reader.person(row.removedBy ?? NOBODY), at: row.removedAt },
      },
    ]);
    if (!there) {
      return;
    }
    const file = { id: row.id, name: row.name, size: row.size, preview: row.preview === 'drawn' };
    if (row.commentId === null) {
      files.push({ file: { ...file, comment: null }, place: 0 });
    } else if (row.commentAt !== null && row.commentPlace !== null) {
      files.push({
        file: {
          ...file,
          comment: {
            id: row.commentId,
            author: reader.person(row.commentAuthor ?? NOBODY),
            at: row.commentAt,
            earlier: Math.min(
              Math.floor((row.commentPlace - 1) / history.chunk),
              history.maxEarlier,
            ),
          },
        },
        place: row.commentPlace,
      });
    }
  });
  // The history's own order: the description first, then the newest comment. The sort is
  // stable, so the files of one text keep the order they were loaded in, oldest first.
  return {
    byText,
    files: files.sort((a, b) => a.place - b.place).map(({ file }) => file),
  };
}
