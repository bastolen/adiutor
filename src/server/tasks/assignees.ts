/**
 * @file Assigning a task (decision 0088): the people who do the work. A task
 * can have several, or none, and everyone who reads the project sees them,
 * by name.
 *
 * - **Who may be assigned:** whoever works on the project now
 *   (`assignableIn`, on the projects module's `worksOnProjectSql`): one of
 *   its staff members whose staff role works, or an Admin or Client at an
 *   active company with Work access. An assignee who stops working on it no
 *   longer counts (`loadAssignees`).
 * - **Who assigns:** whoever works on the project (`mayAssign`), anyone who
 *   may be assigned, themselves too; and they remove anyone the task is
 *   assigned to.
 * - **People are named by their key in the project** (`personKey`), never by
 *   a user ID, which someone at a company doesn't get.
 *
 * Assigning someone subscribes them too. Every person assigned or removed
 * gets an `assignees` entry in the history, and the task's last activity
 * moves.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { task, taskEntry, taskParticipant } from '@/db/schema';
import { visibleName } from '@/lib/display-name';
import { MENTION_KEY_LENGTH } from '@/lib/requests';
import { mayAssign, type TaskAssignmentChange } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, ServiceError } from '../errors';
import { getTaskAccess } from './access';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { assignableIn, subscribeAutomatically, TASK_ASSIGNED } from './participants';
import personKey, { byNameThenKey } from './person-key';
import { tellTaskAssigned } from './tell-people';

/**
 * The most people one change adds, and the most it removes (and subscribes
 * or unsubscribes, in `subscribers.ts`): more than a dialog ever sends.
 */
export const MAX_TASK_PEOPLE_CHANGES = 50;

/** The keys of a change: at most {@link MAX_TASK_PEOPLE_CHANGES}, none longer than a key is. */
export const personKeysSchema = z
  .array(z.string().max(MENTION_KEY_LENGTH))
  .max(MAX_TASK_PEOPLE_CHANGES);

/** Someone who may be assigned to a task, as the dialog that assigns it lists them. */
export interface AssignableTaskPerson {
  /**
   * What stands for them in the dialog (`personKey`): only valid in the
   * task's project, and it says nothing about who they are. Never a user ID.
   */
  key: string;
  /** Their name. */
  name: string;
  /** Whether they're on the staff, so their initials take the staff's colour. */
  staff: boolean;
  /** Whether the task is assigned to them now. */
  assigned: boolean;
  /** Whether they're the one who asked for the list. */
  isViewer: boolean;
}

/**
 * Adds people to a task's assignees and removes others. Each person is a
 * change of their own, made while the task is locked: someone assigned
 * already isn't added again, someone who isn't isn't removed, and what a
 * colleague did meanwhile about anyone else stays. So nothing is refused
 * because the task changed, and two people who both assign the same
 * colleague both get what they asked for. Someone in both lists is added.
 *
 * A key to add must stand for someone who works on the project
 * (`assignableIn`); they're locked with the actor (`FOR SHARE`, one
 * statement, in ID order) and checked again as they are by then. A key to
 * remove stands for anyone the task is assigned to, also someone who has
 * stopped working on the project since; one that stands for nobody is left
 * alone. The people to remove are found before the change and locked with
 * the actor too, since the entry that says they were removed points at
 * their account: taking their row later, after the task's, could deadlock
 * with a change of their access that tidies their places (see "Lock order"
 * in `docs/security-measures.md`). Someone assigned only after they were
 * found isn't removed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project.
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.add - The keys of the people to assign.
 * @param input.remove - The keys of the people to remove.
 * @returns How many people were added and removed.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the task,
 *   `forbidden` without `project:work`, `invalid` while the project is archived
 *   (`errors.projects.archived`) or when a key to add stands for nobody who works on the project
 *   (`errors.tasks.notAssignable`), `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When a list holds something that can't be a key, or too many.
 */
export async function changeTaskAssignees(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string; add: readonly string[]; remove: readonly string[] },
): Promise<{ added: number; removed: number }> {
  const access = await taskToChange(ctx, actor, input.task, 'project:work');
  const addKeys = [...new Set(personKeysSchema.parse(input.add))];
  const removeKeys = new Set(
    personKeysSchema.parse(input.remove).filter((key) => !addKeys.includes(key)),
  );
  await assertTaskChangeLimit(ctx, actor);

  const projectId = access.project.id;
  const offered = new Map(
    (await assignableIn(ctx.db, projectId)).map(({ id }) => [personKey(projectId, id), id]),
  );
  const add = addKeys.flatMap((key) => offered.get(key) ?? []);
  if (add.length < addKeys.length) {
    throw new ServiceError('invalid', 'errors.tasks.notAssignable');
  }
  // Whom the keys to remove stand for: anyone it's assigned to now, also someone who stopped working
  // on the project.
  const assignedNow = await ctx.db
    .select({ userId: taskParticipant.userId })
    .from(taskParticipant)
    .where(and(eq(taskParticipant.taskId, access.task.id), TASK_ASSIGNED));
  const remove = new Set(
    assignedNow.flatMap(({ userId }) =>
      removeKeys.has(personKey(projectId, userId)) ? [userId] : [],
    ),
  );

  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      // As they are by now, with their rows locked: still someone who works on the project.
      if ((await assignableIn(tx, locked.project.id, add)).length < add.length) {
        throw new ServiceError('invalid', 'errors.tasks.notAssignable');
      }
      const onIt = (
        await tx
          .select({ userId: taskParticipant.userId })
          .from(taskParticipant)
          .where(and(eq(taskParticipant.taskId, locked.task.id), TASK_ASSIGNED))
      ).map(({ userId }) => userId);
      const adding = add.filter((id) => !onIt.includes(id));
      // Only the people locked for it: someone assigned since was never asked to be removed.
      const removing = onIt.filter((id) => remove.has(id));
      if (adding.length === 0 && removing.length === 0) {
        return { added: 0, removed: 0 };
      }
      if (adding.length > 0) {
        await tx.insert(taskParticipant).values(
          adding.map((userId) => ({
            taskId: locked.task.id,
            userId,
            role: 'assignee' as const,
            createdAt: TASK_CHANGE_MOMENT,
          })),
        );
        await subscribeAutomatically(tx, locked.task.id, adding);
      }
      if (removing.length > 0) {
        await tx
          .delete(taskParticipant)
          .where(
            and(
              eq(taskParticipant.taskId, locked.task.id),
              inArray(taskParticipant.userId, removing),
              TASK_ASSIGNED,
            ),
          );
      }
      /**
       * The history entry of one person assigned or removed.
       *
       * @param personId - Who it's about.
       * @param change - Whether they were assigned or removed.
       * @returns The entry's values.
       */
      const entry = (personId: string, change: TaskAssignmentChange) => ({
        taskId: locked.task.id,
        kind: 'assignees' as const,
        authorId: actor.id,
        personId,
        toValue: change,
        createdAt: TASK_CHANGE_MOMENT,
      });
      const stored = await tx
        .insert(taskEntry)
        .values([
          ...adding.map((id) => entry(id, 'assigned')),
          ...removing.map((id) => entry(id, 'unassigned')),
        ])
        .returning({
          id: taskEntry.id,
          personId: taskEntry.personId,
          toValue: taskEntry.toValue,
          createdAt: taskEntry.createdAt,
        });
      const latest = Math.max(...stored.map(({ createdAt }) => createdAt.getTime()));
      await tx
        .update(task)
        .set({ lastActivityAt: new Date(latest) })
        .where(eq(task.id, locked.task.id));
      // The people assigned hear of it; the people removed don't.
      await tellTaskAssigned(
        tx,
        { task: locked.task, actorId: actor.id },
        stored.flatMap(({ id, personId, toValue }) =>
          personId !== null && toValue === 'assigned' ? [{ userId: personId, entryId: id }] : [],
        ),
      );
      return { added: adding.length, removed: removing.length };
    },
    // The people a change adds or removes, whose accounts its rows point at.
    { alsoLock: [...add, ...remove] },
  );
}

/**
 * Lists who may be assigned to a task, for the dialog that assigns it: the
 * people who work on its project, by name, each with their key in the
 * project and whether the task is assigned to them now. Never a user ID.
 * Someone without a name to show isn't listed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project (`mayAssign`).
 * @param ref - The task, as its address names it.
 * @returns The people.
 * @throws {ServiceError} `not_found` when the actor may not see the task, `forbidden` when they
 *   may not assign it.
 */
export async function listAssignable(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<AssignableTaskPerson[]> {
  const { task: found, project, permissions } = await getTaskAccess(ctx.db, actor, ref);
  if (!mayAssign(permissions)) {
    throw forbiddenError();
  }
  const [people, assigned] = await Promise.all([
    assignableIn(ctx.db, project.id),
    ctx.db
      .select({ userId: taskParticipant.userId })
      .from(taskParticipant)
      .where(and(eq(taskParticipant.taskId, found.id), TASK_ASSIGNED)),
  ]);
  const assignedIds = new Set(assigned.map(({ userId }) => userId));
  return people
    .flatMap(({ id, name, platformRole }) => {
      const shown = visibleName(name);
      return shown === null
        ? []
        : [
            {
              key: personKey(project.id, id),
              name: shown,
              staff: platformRole !== null,
              assigned: assignedIds.has(id),
              isViewer: id === actor.id,
            },
          ];
    })
    .sort(byNameThenKey);
}
