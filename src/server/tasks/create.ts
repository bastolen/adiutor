/**
 * @file Creating a task in a project (decision 0088): whoever works on the
 * project (`project:work`) creates one with its title, and, if they like, a
 * description, a priority, a due date and the task it's a subtask of. It
 * takes the project's next number while the project's row is locked
 * (`takeTaskNumber`), so `ABC-1` and `DEF-1` both exist and no two tasks of a
 * project share a number. Creating a task leaves no entry in its history:
 * the task says who created it, and when (a new subtask's parent gets an
 * entry, `subtasks`). Its creator is subscribed to it, and so is everyone
 * its description mentions.
 */
import { and, eq } from 'drizzle-orm';

import { task } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { WRITTEN_TEXT_FORMAT } from '@/lib/requests';
import type { TaskPriority } from '@/lib/tasks';
import { formatTaskNumber, parseTaskReference } from '@/lib/tasks';
import {
  taskDescriptionSchema,
  taskDueSchema,
  taskPrioritySchema,
  taskTitleSchema,
} from '@/lib/validation';

import type { Actor } from '../actor';
import { claimAttachments } from '../attachments';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { lockProjectForChange, takeTaskNumber } from '../projects';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { actingUserId } from '../signed-in-as';
import withoutStaffPageLinks from '../staff-links';
import { mentionedInText, storeTaskMentions } from './mentions';
import { subscribeAutomatically } from './participants';
import { projectForNewTask, type RequestToLink, storeRequestLink } from './request-links';
import { assertTakesSubtask, recordSubtaskChange } from './subtasks';
import { tellTaskMentioned } from './tell-people';

/** A new task as its form sends it. */
export interface NewTask {
  /** The project's key, as its address names it. */
  project: string;
  /** The task's title. */
  title: string;
  /** What it's about, in Markdown; may be empty. */
  description: string;
  /** Its priority (`TASK_PRIORITIES`). */
  priority: TaskPriority | string;
  /** Its due date (`YYYY-MM-DD`), or `''` for none. */
  due: string;
  /** Files the creator uploaded for its description (`claimAttachments`, decision 0089). */
  attachments?: readonly string[];
  /**
   * The task it's a subtask of, as its address names it ("WEB-1"), in the
   * same project; `''` or left out for a task of its own.
   */
  parent?: string;
}

/**
 * Creates a task in a project, as its next number.
 *
 * Everyone who reads the project reads the task, companies included, so a
 * link to one of the staff's pages in its description is kept as its text
 * (`withoutStaffPageLinks`). The people its description mentions are stored
 * with it (`storeTaskMentions`), each locked with the creator, and so are the
 * files the creator uploaded for it (`claimAttachments`). The creator is
 * subscribed to it, and so are the people it mentions.
 *
 * A subtask is created under a task of the same project that isn't a subtask
 * itself, while the parent's row is locked (after the project's), so the
 * parent can't become a subtask meanwhile, and past `MAX_SUBTASKS` it's
 * refused. The parent's history says it was added, and its last activity
 * moves.
 *
 * A task made from a request (decision 0090) is linked to it in the same
 * transaction: the request's side, as the module that links them checked
 * it, is checked again and its row locked after the new task's
 * (`options.request`), and the link counts against the request's limit.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` there.
 * @param input - The form's fields.
 * @param options - Options.
 * @param options.request - The request to link the new task to.
 * @returns The new task's number with its project's key, e.g. "ABC-12".
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the project,
 *   `forbidden` without `project:work`, `invalid` with `errors.projects.archived` while it's
 *   archived or for a parent that can't take a subtask (`errors.tasks.subtasks.*`; a parent the
 *   project doesn't have is `not_found`), `rate_limited` past `RATE_LIMITS.tasksPerUser`;
 *   what the request's lock refuses, `invalid` past its limit
 *   (`errors.tasks.requests.requestFull`), and `invalid` or `conflict` for files that can't be
 *   sent with it.
 * @throws {ZodError} When a field isn't valid.
 */
export async function createTask(
  ctx: ServiceContext,
  actor: Actor,
  input: NewTask,
  options: { request?: RequestToLink } = {},
): Promise<{ reference: string }> {
  const access = await projectForNewTask(ctx, actor, input.project);
  const title = taskTitleSchema.parse(input.title);
  const typed = taskDescriptionSchema.parse(input.description);
  const priority = taskPrioritySchema.parse(input.priority);
  const due = taskDueSchema.parse(input.due);
  const parent = input.parent ? parseTaskReference(input.parent) : null;
  if (input.parent && (parent === null || parent.key !== access.project.key)) {
    throw notFoundError();
  }
  await assertRateLimit(ctx, `task:user:${actingUserId(actor)}`, RATE_LIMITS.tasksPerUser);
  // Past the limit, as reading the text costs time.
  const description = withoutStaffPageLinks(typed, ctx.baseUrl);
  // The people it mentions are locked with the creator, so a deactivation takes turns with it.
  const mentioned = await mentionedInText(ctx.db, actor.id, access.project.id, description);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:work', {
      alsoLock: mentioned,
      throughCompanies: true,
    });
    // The parent after the project's row, as every task's lock comes after it.
    const [parentRow] =
      parent === null
        ? []
        : await tx
            .select()
            .from(task)
            .where(and(eq(task.projectId, locked.project.id), eq(task.number, parent.number)))
            .for('no key update');
    if (parent !== null && !parentRow) {
      throw notFoundError();
    }
    if (parentRow) {
      await assertTakesSubtask(tx, parentRow);
    }
    const { number, takenAt } = await takeTaskNumber(tx, locked.project.id);
    const created = firstRow(
      await tx
        .insert(task)
        .values({
          projectId: locked.project.id,
          number,
          title,
          description,
          descriptionFormat: WRITTEN_TEXT_FORMAT,
          priority,
          dueOn: due,
          parentId: parentRow?.id ?? null,
          createdBy: actor.id,
          // Created and last active at one moment: when its number was taken.
          createdAt: takenAt,
          lastActivityAt: takenAt,
        })
        .returning({ id: task.id }),
      'the new task',
    );
    await subscribeAutomatically(tx, created.id, [actor.id]);
    if (parentRow) {
      await recordSubtaskChange(tx, actor, {
        parentId: parentRow.id,
        subtaskId: created.id,
        to: 'added',
        onSubtask: false,
      });
    }
    // The people the description mentions, once the task it belongs to is there; they're told.
    const mentions = await storeTaskMentions(
      tx,
      actor,
      { projectId: locked.project.id, taskId: created.id, entryId: null },
      description,
    );
    if (options.request) {
      // The request's row after the new task's (a change to a request never locks a task), and
      // before the files, as a request's own changes take them.
      await options.request.lock(tx);
      await storeRequestLink(tx, actor, created.id, options.request);
    }
    await tellTaskMentioned(
      tx,
      { task: { id: created.id, projectId: locked.project.id }, actorId: actor.id },
      mentions,
      null,
    );
    await claimAttachments(
      tx,
      actor,
      { taskId: created.id, taskEntryId: null },
      input.attachments ?? [],
    );
    return { reference: formatTaskNumber(locked.project.key, number) };
  });
}
