/**
 * @file Creating a task in a project (decision 0088): whoever works on the
 * project (`project:work`) creates one with its title, and, if they like, a
 * description, a priority and a due date. It takes the project's next number
 * while the project's row is locked (`takeTaskNumber`), so `ABC-1` and
 * `DEF-1` both exist and no two tasks of a project share a number. Creating
 * a task leaves no entry in its history: the task says who created it, and
 * when. Its creator is subscribed to it, and so is the project's lead while
 * they work on it, and so is everyone its description mentions.
 */
import { and, eq } from 'drizzle-orm';

import { task, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { WRITTEN_TEXT_FORMAT } from '@/lib/requests';
import type { TaskPriority } from '@/lib/tasks';
import { formatTaskNumber } from '@/lib/tasks';
import {
  taskDescriptionSchema,
  taskDueSchema,
  taskPrioritySchema,
  taskTitleSchema,
} from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import {
  assertMayChange,
  getProjectAccess,
  lockProjectForChange,
  takeTaskNumber,
  worksOnProjectSql,
} from '../projects';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { actingUserId } from '../signed-in-as';
import withoutStaffPageLinks from '../staff-links';
import { mentionedInText, storeTaskMentions } from './mentions';
import { subscribeAutomatically } from './participants';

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
}

/**
 * Creates a task in a project, as its next number.
 *
 * Everyone who reads the project reads the task, companies included, so a
 * link to one of the staff's pages in its description is kept as its text
 * (`withoutStaffPageLinks`). The people its description mentions are stored
 * with it (`storeTaskMentions`), each locked with the creator. The creator
 * is subscribed to it, and so are the project's lead while they work on it
 * and the people it mentions.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` there.
 * @param input - The form's fields.
 * @returns The new task's number with its project's key, e.g. "ABC-12".
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the project,
 *   `forbidden` without `project:work`, `invalid` with `errors.projects.archived` while it's
 *   archived, `rate_limited` past `RATE_LIMITS.tasksPerUser`.
 * @throws {ZodError} When a field isn't valid.
 */
export async function createTask(
  ctx: ServiceContext,
  actor: Actor,
  input: NewTask,
): Promise<{ reference: string }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:work');
  const title = taskTitleSchema.parse(input.title);
  const typed = taskDescriptionSchema.parse(input.description);
  const priority = taskPrioritySchema.parse(input.priority);
  const due = taskDueSchema.parse(input.due);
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
          createdBy: actor.id,
          // Created and last active at one moment: when its number was taken.
          createdAt: takenAt,
          lastActivityAt: takenAt,
        })
        .returning({ id: task.id }),
      'the new task',
    );
    // The lead follows every new task of the project, while they count as its lead.
    const { leadId } = locked.project;
    const lead =
      leadId === null
        ? []
        : await tx
            .select({ id: user.id })
            .from(user)
            .where(and(eq(user.id, leadId), worksOnProjectSql(user, locked.project.id)));
    await subscribeAutomatically(tx, created.id, [actor.id, ...lead.map(({ id }) => id)]);
    // The people the description mentions, once the task it belongs to is there.
    await storeTaskMentions(
      tx,
      actor,
      { projectId: locked.project.id, taskId: created.id, entryId: null },
      description,
    );
    return { reference: formatTaskNumber(locked.project.key, number) };
  });
}
