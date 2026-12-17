/**
 * @file The projects someone has, for a list outside this module that spans
 * projects (My tasks, decision 0088, and the tasks linked to a request): the
 * projects they work on now and those they see, as subqueries that list
 * joins on, whether they work on any or comment in any (who may upload a
 * file for a task, decision 0089), and whether a key names a project they
 * see. Nothing outside this folder reads `project`
 * itself, so these are how another module learns which projects count.
 */
import { and, eq, isNull } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { project, user } from '@/db/schema';

import type { Actor } from '../actor';
import { commentsOnProjectSql, visibleProjects, worksOnProjectSql } from './access';

/**
 * The projects someone works on now, as a subquery for a list of another
 * module to join on (`worked_on_project`, with each project's `id`, `key`
 * and `name`): the projects they see, that aren't archived, and where their
 * own account works on it (`worksOnProjectSql`: one of its staff members
 * whose staff role works, or an Admin or Client at an active company with
 * Work access), read from the rows as they are when the list is read.
 * Someone who only follows or reads a project (a Watcher, Finance, the
 * staff who manage every project without being in it) works on none.
 *
 * @param db - The database, which builds the subquery.
 * @param actor - Whose projects.
 * @returns The subquery, as `worked_on_project`.
 */
export function projectsWorkedOnBy(db: DatabaseOrTransaction, actor: Actor) {
  return db
    .select({ id: project.id, key: project.key, name: project.name })
    .from(project)
    .innerJoin(user, eq(user.id, actor.id))
    .where(
      and(isNull(project.archivedAt), visibleProjects(actor), worksOnProjectSql(user, project.id)),
    )
    .as('worked_on_project');
}

/**
 * The projects someone sees now, archived or not, as a subquery for a list
 * of another module to join on (`seen_project`, with each project's `id`,
 * `key` and `name`): every project for the staff who manage projects,
 * otherwise those they're a staff member of and those an active company of
 * theirs has access to (`visibleProjects`). Whoever sees a project reads its
 * tasks.
 *
 * @param db - The database, which builds the subquery.
 * @param actor - Whose projects.
 * @returns The subquery, as `seen_project`.
 */
export function projectsSeenBy(db: DatabaseOrTransaction, actor: Actor) {
  return db
    .select({ id: project.id, key: project.key, name: project.name })
    .from(project)
    .where(visibleProjects(actor))
    .as('seen_project');
}

/** The projects someone works on now, as {@link projectsWorkedOnBy} gives them to join on. */
export type ProjectsWorkedOn = ReturnType<typeof projectsWorkedOnBy>;

/**
 * Whether someone works on a project now ({@link projectsWorkedOnBy}), so a
 * task there may be assigned to them. It refuses no one; it only answers for
 * the actor themself.
 *
 * @param db - The database.
 * @param actor - Who.
 * @returns Whether they work on any project.
 */
export async function worksOnAnyProject(db: DatabaseOrTransaction, actor: Actor): Promise<boolean> {
  const workedOn = projectsWorkedOnBy(db, actor);
  const [found] = await db.select({ id: workedOn.id }).from(workedOn).limit(1);
  return found !== undefined;
}

/**
 * Whether someone may comment on the tasks of a project now: one they see
 * that isn't archived, where their own account comments
 * (`commentsOnProjectSql`: one of its staff members, Finance too, or an
 * Admin or Client at an active company with access). It refuses no one; it
 * only answers for the actor themself.
 *
 * @param db - The database.
 * @param actor - Who.
 * @returns Whether they comment in any project.
 */
export async function commentsInAnyProject(
  db: DatabaseOrTransaction,
  actor: Actor,
): Promise<boolean> {
  const [found] = await db
    .select({ id: project.id })
    .from(project)
    .innerJoin(user, eq(user.id, actor.id))
    .where(
      and(
        isNull(project.archivedAt),
        visibleProjects(actor),
        commentsOnProjectSql(user, project.id),
      ),
    )
    .limit(1);
  return found !== undefined;
}

/**
 * Whether a key names a project someone sees, archived or not, as its
 * address would find it: for a search that reads a number with a project's
 * key ("WEB-12"), which is a word like any other when the key names none.
 *
 * @param db - The database.
 * @param actor - Who searches.
 * @param key - The key, in capitals.
 * @returns Whether it names a project they see.
 */
export async function seesProjectWithKey(
  db: DatabaseOrTransaction,
  actor: Actor,
  key: string,
): Promise<boolean> {
  const [found] = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.key, key), visibleProjects(actor)))
    .limit(1);
  return found !== undefined;
}
