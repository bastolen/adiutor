/**
 * @file Taking people off tasks once they lost their place there (decision
 * 0088): an assignee who no longer works on the task's project, a
 * subscriber who no longer reads it. Called in the transaction that took the
 * access away, after the change itself, so it goes by what they may do by
 * then:
 *
 * - by the projects module, through the service context's
 *   `afterProjectPeopleChange` (it can't import the tasks, which import it):
 *   a staff member taken off a project, a company's access taken away, or
 *   its level changed (at Follow its people stop being assignees and stay
 *   subscribers);
 * - by the people services: a staff role changed or ended, a membership
 *   changed or removed, a company deactivated, an account deactivated. A
 *   deleted account takes its rows with it.
 *
 * Who's on a task is only ever read as far as they still count
 * (`loadAssignees`, `loadSubscribers`), so this is tidiness, never the check.
 * It deletes only `task_participant` rows, locked in ID order, and locks no
 * task or project, so it takes no lock out of the order of "Lock order" in
 * `docs/security-measures.md`. A change that adds someone to a task at the
 * same moment as their membership is removed only shares their user row
 * (`FOR SHARE` both), so a row can be left behind then; it never counts.
 * Mentions (`task_mention`) stay: they're part of the text.
 */
import { and, asc, eq, inArray, or, type SQL, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { membership, task, taskParticipant, user } from '@/db/schema';

import { readsProjectSql, worksOnProjectSql } from '../projects';
import { TASK_ASSIGNED, TASK_SUBSCRIBED } from './participants';

/**
 * Whose places on tasks a change may have taken away: one person, or
 * everyone at a company, on the tasks of one project (as a change to who's
 * in a project names them, `ProjectPeopleChange`) or, without `projectId`,
 * of every project.
 */
export type TaskPeopleScope = { projectId?: string } & ({ userId: string } | { companyId: string });

/**
 * The condition that a condition doesn't hold: false or unknown. The
 * conditions of who works on a project or reads it can be unknown for
 * someone without a staff role (`platform_role in (…)` is then `null`), and
 * `not` would keep that unknown, which no `where` keeps.
 *
 * @param condition - The condition.
 * @returns Its denial, never unknown.
 */
function doesNotHold(condition: SQL): SQL {
  return sql`(${condition}) is not true`;
}

/**
 * The condition that keeps the rows of the people a scope names, with the
 * task joined.
 *
 * @param scope - The scope.
 * @param tx - The transaction, for the subquery of a company's people.
 * @returns The condition.
 */
function inScope(scope: TaskPeopleScope, tx: DatabaseTransaction): SQL | undefined {
  const people =
    'userId' in scope
      ? eq(taskParticipant.userId, scope.userId)
      : inArray(
          taskParticipant.userId,
          tx
            .select({ id: membership.userId })
            .from(membership)
            .where(eq(membership.companyId, scope.companyId)),
        );
  return and(
    people,
    scope.projectId === undefined ? undefined : eq(task.projectId, scope.projectId),
  );
}

/**
 * Takes the people a scope names off the tasks where they lost their place:
 * as an assignee where they no longer work on the task's project
 * (`worksOnProjectSql`), as a subscriber where they no longer read it
 * (`readsProjectSql`, the staff who manage every project included). The
 * other role of someone on a task in both stays as it holds. No entry in the
 * history: they were never taken off by someone.
 *
 * @param tx - The transaction that took the access away, after the change itself.
 * @param scope - Whose places to look at.
 * @returns How many rows were removed.
 */
export default async function tidyTaskPeople(
  tx: DatabaseTransaction,
  scope: TaskPeopleScope,
): Promise<number> {
  const stale = await tx
    .select({ id: taskParticipant.id })
    .from(taskParticipant)
    .innerJoin(task, eq(task.id, taskParticipant.taskId))
    .innerJoin(user, eq(user.id, taskParticipant.userId))
    .where(
      and(
        inScope(scope, tx),
        or(
          and(TASK_ASSIGNED, doesNotHold(worksOnProjectSql(user, task.projectId))),
          and(TASK_SUBSCRIBED, doesNotHold(readsProjectSql(user, task.projectId))),
        ),
      ),
    )
    .orderBy(asc(taskParticipant.id))
    .for('update', { of: taskParticipant });
  if (stale.length === 0) {
    return 0;
  }
  await tx.delete(taskParticipant).where(
    inArray(
      taskParticipant.id,
      stale.map(({ id }) => id),
    ),
  );
  return stale.length;
}
