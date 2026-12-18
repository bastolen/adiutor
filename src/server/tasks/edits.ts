/**
 * @file Editing a task's texts (decision 0088): its description, by whoever
 * works on the project, and a comment, by its author while they may still
 * comment; neither while the task is done or cancelled (`rules.ts` in
 * `src/lib/tasks`). Each edit keeps the text it replaced as a
 * `task_text_version`, which only the staff who read the project see, and
 * notes when the text was edited, which everyone sees. An edit leaves no
 * entry in the history and doesn't move the task's last activity: it
 * corrects what's there. The editor sends how many times the text had been
 * edited when they started, so an edit that crossed another is refused
 * (`errors.tasks.textChanged`) rather than overwriting it. An edit may add
 * files the editor uploaded (`claimAttachments`, decision 0089); one that
 * only adds files changed the text, without a version, as its words stay.
 *
 * A text's mentions are rows that belong to the text as it is. An edit
 * gives them back to the editor as mentions that are being written
 * (`editableTaskText`), and stores them afresh with the new text, also a
 * mention of the editor themselves or of someone who has left the project,
 * whom a new text couldn't mention (`peopleMentionedIn`); the version keeps
 * them as plain "@Name" text. Someone the edit mentions newly is subscribed
 * to the task and told of it (`tellTaskMentioned`, decision 0091); someone
 * it mentioned already isn't again.
 */
import { and, count, eq, isNull } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { task, taskEntry, taskTextVersion } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { type RequestTextFormat, WRITTEN_TEXT_FORMAT } from '@/lib/requests';
import { mayEditTaskComment, mayEditTaskDescription } from '@/lib/tasks';
import { taskCommentSchema, taskDescriptionSchema } from '@/lib/validation';

import type { Actor } from '../actor';
import { claimAttachments } from '../attachments';
import type { ServiceContext } from '../context';
import { forbiddenError, notFoundError, parseId, ServiceError } from '../errors';
import withoutStaffPageLinks from '../staff-links';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import {
  editableTaskText,
  forgetTextMentions,
  loadTextMentions,
  mentionedInText,
  peopleMentionedIn,
  storeTaskMentions,
  versionText,
} from './mentions';
import { tellTaskMentioned } from './tell-people';

/** What an edit did. */
export interface TaskEditResult {
  /** Whether the text or its files changed. */
  changed: boolean;
}

/** The text an edit is about: the description (no entry), or a comment. */
interface EditedText {
  /** The task's project, which the mentions' keys are for. */
  projectId: string;
  /** The task. */
  taskId: string;
  /** The comment; `null` for the description. */
  entryId: string | null;
  /** The text as it's stored. */
  stored: string;
  /** Its format. */
  format: RequestTextFormat;
}

/**
 * How many times a text has been edited: its versions.
 *
 * @param tx - The change's transaction.
 * @param text - The text.
 * @returns The count.
 */
async function editsOf(tx: DatabaseTransaction, text: EditedText): Promise<number> {
  return firstRow(
    await tx
      .select({ total: count() })
      .from(taskTextVersion)
      .where(
        and(
          eq(taskTextVersion.taskId, text.taskId),
          text.entryId === null
            ? isNull(taskTextVersion.entryId)
            : eq(taskTextVersion.entryId, text.entryId),
        ),
      ),
    'the version count',
  ).total;
}

/**
 * Makes an edit inside its change's transaction: refuses an edit the rules
 * don't allow on the task as it's locked (by then that can only be a closed
 * task: the rest was checked before), and a text someone edited meanwhile.
 * A changed text keeps the stored one as a version, its mentions as names,
 * is stored with its mentions afresh, and notes when it was edited. A text
 * that's the same as the one its editor started from stays as it was. The
 * files the editor uploaded are added to it either way.
 *
 * @param tx - The change's transaction, with the task locked.
 * @param actor - The editor.
 * @param edit - What's edited.
 * @param edit.text - The text as it's stored now.
 * @param edit.written - The new text, as it's to be stored, its mentions as the editor sent them.
 * @param edit.edits - How many times the text had been edited when the editor started.
 * @param edit.allowed - Whether the rules allow the edit on the task as it's locked.
 * @param edit.attachments - Files the editor uploaded to add to the text.
 * @returns Whether the text or its files changed.
 * @throws {ServiceError} `invalid` for a closed task (`errors.tasks.closedNoEdit`), `conflict`
 *   when someone edited the text meanwhile (`errors.tasks.textChanged`); `invalid` or `conflict`
 *   for files that can't be added (`claimAttachments`).
 */
async function applyTaskEdit(
  tx: DatabaseTransaction,
  actor: Actor,
  edit: {
    text: EditedText;
    written: string;
    edits: number;
    allowed: boolean;
    attachments: readonly string[];
  },
): Promise<TaskEditResult> {
  const { text, written } = edit;
  if (!edit.allowed) {
    throw new ServiceError('invalid', 'errors.tasks.closedNoEdit');
  }
  if ((await editsOf(tx, text)) !== edit.edits) {
    throw new ServiceError('conflict', 'errors.tasks.textChanged');
  }
  const attached = await claimAttachments(
    tx,
    actor,
    { taskId: text.taskId, taskEntryId: text.entryId },
    edit.attachments,
  );
  const mentions = await loadTextMentions(tx, text);
  if (
    editableTaskText(text.stored, mentions, text.projectId) === written &&
    text.format === WRITTEN_TEXT_FORMAT
  ) {
    return { changed: attached > 0 };
  }
  // The version keeps its mentions as names: their rows go with the text as it was.
  await tx.insert(taskTextVersion).values({
    taskId: text.taskId,
    entryId: text.entryId,
    body: versionText(text.stored, mentions),
    bodyFormat: text.format,
    editedBy: actor.id,
    createdAt: TASK_CHANGE_MOMENT,
  });
  if (text.entryId === null) {
    await tx
      .update(task)
      .set({
        description: written,
        descriptionFormat: WRITTEN_TEXT_FORMAT,
        descriptionEditedAt: TASK_CHANGE_MOMENT,
      })
      .where(eq(task.id, text.taskId));
  } else {
    await tx
      .update(taskEntry)
      .set({ body: written, bodyFormat: WRITTEN_TEXT_FORMAT, editedAt: TASK_CHANGE_MOMENT })
      .where(eq(taskEntry.id, text.entryId));
  }
  await forgetTextMentions(tx, text);
  // Whoever the text mentioned already isn't subscribed again for an edit, nor told again.
  const before = mentions.flatMap(({ person }) => (person?.id ? [person.id] : []));
  const now = await storeTaskMentions(tx, actor, text, written, before);
  await tellTaskMentioned(
    tx,
    { task: { id: text.taskId, projectId: text.projectId }, actorId: actor.id },
    now.filter((userId) => !before.includes(userId)),
    text.entryId,
  );
  return { changed: true };
}

/**
 * Edits a task's description: whoever works on the project may, while the
 * task is open. It may be emptied: a task needs no description.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the editor sends.
 * @param input.task - The task, as its address names it.
 * @param input.text - The new description, in Markdown.
 * @param input.edits - How many times it had been edited when the editor started.
 * @param input.attachments - Files the editor uploaded to add to it (`claimAttachments`).
 * @returns Whether it or its files changed.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `forbidden`, `invalid` while the project is
 *   archived or the task closed, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`, `conflict`
 *   when someone edited it meanwhile; `invalid` or `conflict` for files that can't be added.
 * @throws {ZodError} When the description is too long.
 */
export async function editTaskDescription(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; text: string; edits: number; attachments?: readonly string[] },
): Promise<TaskEditResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const typed = taskDescriptionSchema.parse(input.text);
  await assertTaskChangeLimit(ctx, actor);
  // Everyone who reads the project reads it: a link to one of the staff's pages is kept as its
  // text. Past the limit, as reading the text costs time.
  const written = withoutStaffPageLinks(typed, ctx.baseUrl);
  // Whoever the description mentions now may still be mentioned by it, and is locked too.
  const already = await peopleMentionedIn(ctx.db, { taskId: access.task.id, entryId: null });
  const mentioned = await mentionedInText(ctx.db, actor.id, access.project.id, written, already);
  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) =>
      applyTaskEdit(tx, actor, {
        text: {
          projectId: locked.project.id,
          taskId: locked.task.id,
          entryId: null,
          stored: locked.task.description,
          format: locked.task.descriptionFormat,
        },
        written,
        edits: input.edits,
        allowed: mayEditTaskDescription(locked.permissions, locked.task.status),
        attachments: input.attachments ?? [],
      }),
    { alsoLock: mentioned },
  );
}

/**
 * Edits a comment on a task: only its author may, while they may still
 * comment in the project and the task is open.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:comment` in the task's project.
 * @param input - What the editor sends.
 * @param input.task - The task, as its address names it.
 * @param input.comment - The comment's ID.
 * @param input.text - The new comment, in Markdown.
 * @param input.edits - How many times it had been edited when the editor started.
 * @param input.attachments - Files the editor uploaded to add to it (`claimAttachments`).
 * @returns Whether it or its files changed.
 * @throws {ServiceError} `signed_in_as`, `not_found` (also for a comment that isn't one of the
 *   task's), `forbidden` for someone else's comment, `invalid` while the project is archived or the
 *   task closed, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`, `conflict` when it was
 *   edited meanwhile; `invalid` or `conflict` for files that can't be added.
 * @throws {ZodError} When the comment is empty or too long.
 */
export async function editTaskComment(
  ctx: ServiceContext,
  actor: Actor,
  input: {
    task: string;
    comment: string;
    text: string;
    edits: number;
    attachments?: readonly string[];
  },
): Promise<TaskEditResult> {
  const access = await taskToChange(ctx, actor, input.task, 'project:comment');
  const commentId = parseId(input.comment);
  const typed = taskCommentSchema.parse(input.text);
  await assertTaskChangeLimit(ctx, actor);
  const written = withoutStaffPageLinks(typed, ctx.baseUrl);
  // Whoever the comment mentions now may still be mentioned by it, and is locked too. Its author is
  // checked in the change: until then nothing is read but the comment's mentions.
  const already = await peopleMentionedIn(ctx.db, { taskId: access.task.id, entryId: commentId });
  const mentioned = await mentionedInText(ctx.db, actor.id, access.project.id, written, already);
  return changeTask(
    ctx,
    actor,
    access,
    'project:comment',
    async (tx, locked) => {
      const [comment] = await tx
        .select({
          id: taskEntry.id,
          authorId: taskEntry.authorId,
          body: taskEntry.body,
          format: taskEntry.bodyFormat,
        })
        .from(taskEntry)
        .where(
          and(
            eq(taskEntry.id, commentId),
            eq(taskEntry.taskId, locked.task.id),
            eq(taskEntry.kind, 'comment'),
          ),
        );
      if (!comment || comment.body === null) {
        throw notFoundError();
      }
      if (comment.authorId !== actor.id) {
        throw forbiddenError();
      }
      return applyTaskEdit(tx, actor, {
        text: {
          projectId: locked.project.id,
          taskId: locked.task.id,
          entryId: comment.id,
          stored: comment.body,
          format: comment.format,
        },
        written,
        edits: input.edits,
        allowed: mayEditTaskComment(locked.permissions, locked.task.status, true),
        attachments: input.attachments ?? [],
      });
    },
    { alsoLock: mentioned },
  );
}
