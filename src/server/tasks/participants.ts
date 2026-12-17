/**
 * @file Who is on a task (`task_participant`) and who may be: the people it's
 * assigned to and its subscribers, as far as they still work on its project
 * or read it, and the people who may be assigned or subscribed. Shared by
 * what changes them (`assignees.ts`, `subscribers.ts`), what subscribes
 * people as they take part (`create.ts`, `comments.ts`, `mentions.ts`), who
 * may be mentioned (`mentions.ts`) and what shows a task (`detail.ts`) or a
 * project's tasks (`list.ts`).
 *
 * A row counts only while its person still works on the project (an
 * assignee) or reads it (a subscriber), worked out whenever it's read
 * (`worksOnProjectSql`, `readsProjectSql`): someone who lost their access is
 * never shown or told, whether or not their row was removed yet.
 */
import { and, eq, inArray, type SQL } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { taskParticipant, user } from '@/db/schema';
import type { PlatformRole } from '@/lib/authz/roles';

import { orderTerms, textOrder } from '../pagination';
import { readsProjectSql, worksOnProjectSql } from '../projects';
import { TASK_CHANGE_MOMENT } from './change';

/** The rows of the people a task is assigned to, among everyone on it. */
export const TASK_ASSIGNED = eq(taskParticipant.role, 'assignee');

/** The rows of the people subscribed to a task, among everyone on it. */
export const TASK_SUBSCRIBED = eq(taskParticipant.role, 'subscriber');

/** Someone on a task, or who may be, as the services know them. */
export interface TaskPersonRow {
  /** Their user ID. */
  id: string;
  /** Their name, as it's stored. */
  name: string;
  /** Their staff role, or `null`. */
  platformRole: PlatformRole | null;
}

/** The columns a {@link TaskPersonRow} is read from. */
const PERSON_COLUMNS = { id: user.id, name: user.name, platformRole: user.platformRole };

/** A task, as the queries here need it. */
interface TaskRef {
  /** Its ID. */
  id: string;
  /** Its project's ID. */
  projectId: string;
}

/**
 * Finds the people who may be assigned to a project's tasks now: active
 * accounts that work on it (`worksOnProjectSql`).
 *
 * @param db - Database client, or the change's transaction.
 * @param projectId - The project.
 * @param among - Only these users; everyone when left out.
 * @returns The people, in no order.
 */
export async function assignableIn(
  db: DatabaseOrTransaction,
  projectId: string,
  among?: readonly string[],
): Promise<TaskPersonRow[]> {
  if (among?.length === 0) {
    return [];
  }
  return db
    .select(PERSON_COLUMNS)
    .from(user)
    .where(
      and(worksOnProjectSql(user, projectId), among ? inArray(user.id, [...among]) : undefined),
    );
}

/**
 * Finds the people whom someone else may subscribe to a project's tasks:
 * active accounts in the project, its staff members and everyone at its
 * active companies, a Watcher too. The staff who only read it because they
 * manage every project subscribe themselves, and aren't offered to others,
 * so nobody learns of staff the project doesn't show them.
 *
 * @param db - Database client, or the change's transaction.
 * @param projectId - The project.
 * @param among - Only these users; everyone when left out.
 * @returns The people, in no order.
 */
export async function subscribableIn(
  db: DatabaseOrTransaction,
  projectId: string,
  among?: readonly string[],
): Promise<TaskPersonRow[]> {
  if (among?.length === 0) {
    return [];
  }
  return db
    .select(PERSON_COLUMNS)
    .from(user)
    .where(
      and(
        readsProjectSql(user, projectId, { throughManaging: false }),
        among ? inArray(user.id, [...among]) : undefined,
      ),
    );
}

/**
 * Loads the people on a task in one role who still count, by name.
 *
 * @param db - Database client, or the change's transaction.
 * @param found - The task.
 * @param role - The rows' role.
 * @param counts - The condition that someone in that role still counts.
 * @returns The people, by name.
 */
async function loadOnTask(
  db: DatabaseOrTransaction,
  found: TaskRef,
  role: SQL,
  counts: SQL,
): Promise<TaskPersonRow[]> {
  return db
    .select(PERSON_COLUMNS)
    .from(taskParticipant)
    .innerJoin(user, eq(user.id, taskParticipant.userId))
    .where(and(eq(taskParticipant.taskId, found.id), role, counts))
    .orderBy(...orderTerms('asc', textOrder(user.name), user.id));
}

/**
 * Loads the people a task is assigned to who still work on its project, by
 * name: for whoever shows them, and whoever tells them something later.
 *
 * @param db - Database client, or the change's transaction.
 * @param found - The task.
 * @returns The assignees, by name.
 */
export async function loadAssignees(
  db: DatabaseOrTransaction,
  found: TaskRef,
): Promise<TaskPersonRow[]> {
  return loadOnTask(db, found, TASK_ASSIGNED, worksOnProjectSql(user, found.projectId));
}

/**
 * Loads the people several tasks of one project are assigned to who still
 * work on it, by name, for a list of the tasks (a project's Tasks table):
 * one query for the whole page.
 *
 * @param db - Database client.
 * @param projectId - The tasks' project.
 * @param taskIds - The tasks.
 * @returns Each task's assignees by name, by task ID; a task without any is left out.
 */
export async function loadAssigneesOfTasks(
  db: DatabaseOrTransaction,
  projectId: string,
  taskIds: readonly string[],
): Promise<Map<string, TaskPersonRow[]>> {
  const byTask = new Map<string, TaskPersonRow[]>();
  if (taskIds.length === 0) {
    return byTask;
  }
  const rows = await db
    .select({ taskId: taskParticipant.taskId, ...PERSON_COLUMNS })
    .from(taskParticipant)
    .innerJoin(user, eq(user.id, taskParticipant.userId))
    .where(
      and(
        inArray(taskParticipant.taskId, [...taskIds]),
        TASK_ASSIGNED,
        worksOnProjectSql(user, projectId),
      ),
    )
    .orderBy(...orderTerms('asc', textOrder(user.name), user.id));
  rows.forEach(({ taskId, ...person }) => {
    byTask.set(taskId, [...(byTask.get(taskId) ?? []), person]);
  });
  return byTask;
}

/**
 * Loads the people subscribed to a task who still read its project, by
 * name: for whoever shows them, and whoever tells them something later. A
 * staff member who manages every project and subscribed themselves counts
 * too.
 *
 * @param db - Database client, or the change's transaction.
 * @param found - The task.
 * @returns The subscribers, by name.
 */
export async function loadSubscribers(
  db: DatabaseOrTransaction,
  found: TaskRef,
): Promise<TaskPersonRow[]> {
  return loadOnTask(db, found, TASK_SUBSCRIBED, readsProjectSql(user, found.projectId));
}

/**
 * Subscribes people to a task because of what they did: they created it,
 * commented on it or were assigned to it, or they lead its project, or
 * because a text of it mentions them. Called
 * in the transaction of that change, for people who read the project.
 * Someone subscribed already stays as they are; someone who unsubscribed is
 * subscribed again.
 *
 * @param tx - The change's transaction.
 * @param taskId - The task.
 * @param userIds - The people.
 */
export async function subscribeAutomatically(
  tx: DatabaseTransaction,
  taskId: string,
  userIds: readonly string[],
): Promise<void> {
  const people = [...new Set(userIds)];
  if (people.length === 0) {
    return;
  }
  await tx
    .insert(taskParticipant)
    .values(
      people.map((userId) => ({
        taskId,
        userId,
        role: 'subscriber' as const,
        createdAt: TASK_CHANGE_MOMENT,
      })),
    )
    .onConflictDoNothing();
}
