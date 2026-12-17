/**
 * @file The Assignee filter of a project's tasks (decision 0088), on its
 * Tasks table and its board: whom it offers and which tasks it keeps. It
 * offers "Me" to someone who works on the project, "Not assigned", and the
 * people a task of the project is assigned to who still work on it, by name,
 * each named in the address by their key in the project (`personKey`), never
 * a user ID. It never lists everyone who may be assigned: a Watcher, or
 * someone at a company that follows the project, would learn of people at
 * other companies who aren't on any of its tasks. An assignee counts only
 * while they still work on the project, as the table shows them, and a
 * value the menu doesn't offer its reader is no filter.
 */
import { and, eq, exists, not, type SQL, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { task, taskParticipant, user } from '@/db/schema';
import { visibleName } from '@/lib/display-name';
import { MENTION_KEY_LENGTH } from '@/lib/requests';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { getProjectAccess, worksOnProjectSql } from '../projects';
import { assignableIn, assigneesInProject, TASK_ASSIGNED } from './participants';
import personKey, { byNameThenKey } from './person-key';

/** Someone the Assignee filter offers by name. */
export interface TaskAssigneeChoice {
  /** What stands for them in the address (`personKey`); never a user ID. */
  key: string;
  /** Their name. */
  name: string;
}

/** What the Assignee filter offers, besides "Not assigned", which it always does. */
export interface TaskAssigneeChoices {
  /** Whether the reader works on the project, so it offers "Me". */
  mayBeAssigned: boolean;
  /**
   * The people a task of the project is assigned to who still work on it,
   * by name; the reader left out, whom "Me" stands for.
   */
  people: TaskAssigneeChoice[];
}

/**
 * The condition that the outer query's task is assigned to someone who
 * still works on its project: anyone, or one person.
 *
 * @param db - Database client, or the transaction.
 * @param projectId - The tasks' project.
 * @param userId - Only this person; anyone when left out.
 * @returns The condition.
 */
function assignedSql(db: DatabaseOrTransaction, projectId: string, userId?: string): SQL {
  return exists(
    db
      .select({ one: sql`1` })
      .from(taskParticipant)
      .innerJoin(user, eq(user.id, taskParticipant.userId))
      .where(
        and(
          eq(taskParticipant.taskId, task.id),
          TASK_ASSIGNED,
          userId === undefined ? undefined : eq(taskParticipant.userId, userId),
          worksOnProjectSql(user, projectId),
        ),
      ),
  );
}

/**
 * The people the Assignee filter offers its reader by name: those a task of
 * the project is assigned to who still work on it, with a name to show,
 * the reader left out ("Me" stands for them), each with their key in the
 * project.
 *
 * @param db - Database client, or the transaction.
 * @param actor - The reader.
 * @param projectId - The project.
 * @returns The people, by name then key.
 */
async function namedAssignees(
  db: DatabaseOrTransaction,
  actor: Actor,
  projectId: string,
): Promise<(TaskAssigneeChoice & { id: string })[]> {
  return (await assigneesInProject(db, projectId))
    .flatMap(({ id, name }) => {
      const shown = visibleName(name);
      return id === actor.id || shown === null
        ? []
        : [{ id, key: personKey(projectId, id), name: shown }];
    })
    .sort(byNameThenKey);
}

/**
 * The condition of the Assignee filter: `none` for the tasks assigned to
 * nobody who still works on the project, `me` for the reader's, or the key
 * of someone the filter names for theirs. A value the filter doesn't offer
 * the reader is no filter: `me` for someone who may not be assigned, a key
 * of the reader themselves or of anyone it doesn't list, and anything else.
 *
 * @param db - Database client, or the transaction.
 * @param actor - The reader, whom `me` stands for.
 * @param projectId - The tasks' project.
 * @param value - The filter asked for.
 * @returns The condition, or nothing for every task.
 */
export async function assigneeCondition(
  db: DatabaseOrTransaction,
  actor: Actor,
  projectId: string,
  value: string | null | undefined,
): Promise<SQL | undefined> {
  if (value === 'none') {
    return not(assignedSql(db, projectId));
  }
  if (value === 'me') {
    return (await assignableIn(db, projectId, [actor.id])).length > 0
      ? assignedSql(db, projectId, actor.id)
      : undefined;
  }
  if (typeof value !== 'string' || value.length !== MENTION_KEY_LENGTH) {
    return undefined;
  }
  const person = (await namedAssignees(db, actor, projectId)).find(({ key }) => key === value);
  return person === undefined ? undefined : assignedSql(db, projectId, person.id);
}

/**
 * Lists what a project's Assignee filter offers its reader: "Me" when they
 * work on it, and the people its tasks are assigned to who still do, by
 * name, each with their key in the project. Someone without a name to show
 * isn't listed.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs to see the project (`project:view`).
 * @param projectKey - The project's key, as its address names it.
 * @returns The choices.
 * @throws {ServiceError} `not_found` if the project doesn't exist, the reader can't see it or
 *   projects are off.
 */
export async function listTaskAssigneeChoices(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
): Promise<TaskAssigneeChoices> {
  const { project } = await getProjectAccess(ctx.db, actor, projectKey);
  const [people, viewer] = await Promise.all([
    namedAssignees(ctx.db, actor, project.id),
    assignableIn(ctx.db, project.id, [actor.id]),
  ]);
  return {
    mayBeAssigned: viewer.length > 0,
    people: people.map(({ key, name }) => ({ key, name })),
  };
}
