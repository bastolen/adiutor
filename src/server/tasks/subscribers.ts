/**
 * @file Who is subscribed to a task (decision 0088): the people who follow it,
 * next to the people it's assigned to. Everyone on a task (assigned or
 * subscribed, rows of `task_participant`) is who will hear about it.
 *
 * - **Who can be subscribed:** anyone who reads the project (the projects
 *   module's `readsProjectSql`). A subscriber who stops reading it no longer
 *   counts (`loadSubscribers`).
 * - **Who changes it:** everyone who reads the project subscribes and
 *   unsubscribes themselves while it isn't archived (`maySubscribeToTask`);
 *   whoever works on it does so for the people in it, its staff members and
 *   its companies' people (`maySubscribeOthers`, `subscribableIn`).
 * - **Automatically:** whoever creates a task, comments on it, is assigned
 *   to it or is mentioned in it is subscribed, and so is the project's lead
 *   to every new task while they work on it (`subscribeAutomatically`); they
 *   can unsubscribe.
 * - **People are named by their key in the project** (`personKey`), never by
 *   a user ID.
 * - **The dialog's list** (`listTaskSubscribable`) has the people in the
 *   project and whoever is subscribed now, so whoever works on it can also
 *   unsubscribe a staff member who isn't in it but subscribed themselves.
 *
 * Subscribing is a preference, not work on the task: it leaves no entry in
 * the history and doesn't move its last activity. Nothing about a task is
 * the staff's alone, so every reader sees its subscribers by name.
 */
import { and, eq, inArray } from 'drizzle-orm';

import { taskParticipant } from '@/db/schema';
import { visibleName } from '@/lib/display-name';
import { maySubscribeOthers } from '@/lib/tasks';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { forbiddenError, ServiceError } from '../errors';
import { assertNotArchived } from '../projects';
import { getTaskAccess } from './access';
import { personKeysSchema } from './assignees';
import { assertTaskChangeLimit, changeTask, TASK_CHANGE_MOMENT, taskToChange } from './change';
import { loadSubscribers, subscribableIn, TASK_SUBSCRIBED } from './participants';
import personKey, { byNameThenKey } from './person-key';

/** Someone who can be subscribed to a task, as the dialog that changes subscribers lists them. */
export interface SubscribableTaskPerson {
  /**
   * What stands for them in the dialog (`personKey`): only valid in the
   * task's project, and it says nothing about who they are. Never a user ID.
   */
  key: string;
  /** Their name. */
  name: string;
  /** Whether they're on the staff, so their initials take the staff's colour. */
  staff: boolean;
  /** Whether they're subscribed now. */
  subscribed: boolean;
  /** Whether they're the one who asked for the list. */
  isViewer: boolean;
}

/**
 * Loads a task for the actor to subscribe or unsubscribe themselves:
 * anyone who reads the project, while it isn't archived.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param ref - The task, as its address names it.
 * @returns The task and its project.
 * @throws {ServiceError} `signed_in_as`, `not_found`, `invalid` (`errors.projects.archived`)
 *   while the project is archived, `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 */
async function ownSubscriptionToChange(ctx: ServiceContext, actor: Actor, ref: string) {
  const access = await taskToChange(ctx, actor, ref, 'project:view');
  assertNotArchived(access.project);
  await assertTaskChangeLimit(ctx, actor);
  return access;
}

/**
 * Subscribes the actor to a task.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:view` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @returns Whether they weren't subscribed before.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the task,
 *   `invalid` (`errors.projects.archived`) while the project is archived, `rate_limited` past
 *   `RATE_LIMITS.taskChangesPerUser`.
 */
export async function subscribeToTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string },
): Promise<{ subscribed: boolean }> {
  const access = await ownSubscriptionToChange(ctx, actor, input.task);
  return changeTask(ctx, actor, access, 'project:view', async (tx, locked) => {
    assertNotArchived(locked.project);
    const added = await tx
      .insert(taskParticipant)
      .values({
        taskId: locked.task.id,
        userId: actor.id,
        role: 'subscriber',
        createdAt: TASK_CHANGE_MOMENT,
      })
      .onConflictDoNothing()
      .returning({ id: taskParticipant.id });
    return { subscribed: added.length > 0 };
  });
}

/**
 * Unsubscribes the actor from a task. Someone it's assigned to stays
 * assigned.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:view` in the task's project.
 * @param input - What the page sends.
 * @param input.task - The task, as its address names it.
 * @returns Whether they were subscribed before.
 * @throws {ServiceError} As {@link subscribeToTask}.
 */
export async function unsubscribeFromTask(
  ctx: ServiceContext,
  actor: Actor,
  input: { task: string },
): Promise<{ unsubscribed: boolean }> {
  const access = await ownSubscriptionToChange(ctx, actor, input.task);
  return changeTask(ctx, actor, access, 'project:view', async (tx, locked) => {
    assertNotArchived(locked.project);
    const removed = await tx
      .delete(taskParticipant)
      .where(
        and(
          eq(taskParticipant.taskId, locked.task.id),
          eq(taskParticipant.userId, actor.id),
          TASK_SUBSCRIBED,
        ),
      )
      .returning({ id: taskParticipant.id });
    return { unsubscribed: removed.length > 0 };
  });
}

/**
 * Subscribes people to a task and unsubscribes others, each a change of its
 * own: someone subscribed already isn't added again, and someone who isn't
 * subscribed isn't removed. Someone in both lists is added.
 *
 * A key to add must stand for someone in the project (`subscribableIn`: its
 * staff members and its companies' people), who is then locked with the
 * actor (`FOR SHARE`) and checked again as they are by then. A key to remove
 * stands for anyone subscribed, also someone who has lost their access since,
 * or who subscribed themselves while managing every project; one that
 * stands for nobody is left alone.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project
 *   (`maySubscribeOthers`).
 * @param input - What the dialog sends.
 * @param input.task - The task, as its address names it.
 * @param input.add - The keys of the people to subscribe.
 * @param input.remove - The keys of the people to unsubscribe.
 * @returns How many people were added and removed.
 * @throws {ServiceError} `signed_in_as`, `not_found` when the actor may not see the task,
 *   `forbidden` without `project:work`, `invalid` while the project is archived
 *   (`errors.projects.archived`) or when a key to add stands for nobody in the project
 *   (`errors.tasks.notSubscribable`), `rate_limited` past `RATE_LIMITS.taskChangesPerUser`.
 * @throws {ZodError} When a list holds something that can't be a key, or too many.
 */
export async function changeTaskSubscribers(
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
    (await subscribableIn(ctx.db, projectId)).map(({ id }) => [personKey(projectId, id), id]),
  );
  const add = addKeys.flatMap((key) => offered.get(key) ?? []);
  if (add.length < addKeys.length) {
    throw new ServiceError('invalid', 'errors.tasks.notSubscribable');
  }

  return changeTask(
    ctx,
    actor,
    access,
    'project:work',
    async (tx, locked) => {
      // As they are by now, with their rows locked: still someone in the project.
      if ((await subscribableIn(tx, locked.project.id, add)).length < add.length) {
        throw new ServiceError('invalid', 'errors.tasks.notSubscribable');
      }
      const subscribed = (
        await tx
          .select({ userId: taskParticipant.userId })
          .from(taskParticipant)
          .where(and(eq(taskParticipant.taskId, locked.task.id), TASK_SUBSCRIBED))
      ).map(({ userId }) => userId);
      const adding = add.filter((id) => !subscribed.includes(id));
      const removing = subscribed.filter((id) => removeKeys.has(personKey(projectId, id)));
      if (adding.length > 0) {
        await tx.insert(taskParticipant).values(
          adding.map((userId) => ({
            taskId: locked.task.id,
            userId,
            role: 'subscriber' as const,
            createdAt: TASK_CHANGE_MOMENT,
          })),
        );
      }
      if (removing.length > 0) {
        await tx
          .delete(taskParticipant)
          .where(
            and(
              eq(taskParticipant.taskId, locked.task.id),
              inArray(taskParticipant.userId, removing),
              TASK_SUBSCRIBED,
            ),
          );
      }
      return { added: adding.length, removed: removing.length };
    },
    { alsoLock: add },
  );
}

/**
 * Lists whom the actor may subscribe to a task or unsubscribe, for the
 * dialog that changes its subscribers: the people in its project (its staff
 * members and its companies' people) and whoever is subscribed now, by name,
 * each with their key in the project and whether they're subscribed now. A
 * staff Admin or Manager who subscribed themselves without being one of its
 * staff members is listed while they're subscribed, since the task shows
 * them to every reader: so the dialog can unsubscribe everyone it shows.
 * Never a user ID. Someone without a name to show isn't listed; they can
 * still subscribe themselves.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:work` in the task's project
 *   (`maySubscribeOthers`).
 * @param ref - The task, as its address names it.
 * @returns The people.
 * @throws {ServiceError} `not_found` when the actor may not see the task, `forbidden` when they
 *   may only change their own subscription.
 */
export async function listTaskSubscribable(
  ctx: ServiceContext,
  actor: Actor,
  ref: string,
): Promise<SubscribableTaskPerson[]> {
  const { task: found, project, permissions } = await getTaskAccess(ctx.db, actor, ref);
  if (!maySubscribeOthers(permissions)) {
    throw forbiddenError();
  }
  const [people, subscribers] = await Promise.all([
    subscribableIn(ctx.db, project.id),
    // The subscribers who still count, as the task shows them.
    loadSubscribers(ctx.db, found),
  ]);
  const subscribedIds = new Set(subscribers.map(({ id }) => id));
  const offered = new Map([...people, ...subscribers].map((person) => [person.id, person]));
  return [...offered.values()]
    .flatMap(({ id, name, platformRole }) => {
      const shown = visibleName(name);
      return shown === null
        ? []
        : [
            {
              key: personKey(project.id, id),
              name: shown,
              staff: platformRole !== null,
              subscribed: subscribedIds.has(id),
              isViewer: id === actor.id,
            },
          ];
    })
    .sort(byNameThenKey);
}
