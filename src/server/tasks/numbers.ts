/**
 * @file The numbers of a project's tasks, in order, for something that goes
 * through all of them a few at a time (a copy of a company's data,
 * decisions 0102 and 0103).
 */
import { and, asc, eq, gt } from 'drizzle-orm';

import { task } from '@/db/schema';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { getProjectAccess } from '../projects';

/**
 * Lists the numbers of a project's tasks, whatever their status, the lowest
 * first. Whoever reads the project reads all of its tasks.
 *
 * @param ctx - Service context.
 * @param actor - The reader.
 * @param projectKey - The project's key.
 * @param options - Which ones.
 * @param options.after - The number to go on after; 0 starts with the first.
 * @param options.limit - How many at most.
 * @returns The numbers.
 * @throws {ServiceError} `not_found` if the project isn't there for the reader (any more).
 */
export default async function listTaskNumbers(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
  options: { after: number; limit: number },
): Promise<number[]> {
  const { project } = await getProjectAccess(ctx.db, actor, projectKey);
  const rows = await ctx.db
    .select({ number: task.number })
    .from(task)
    .where(and(eq(task.projectId, project.id), gt(task.number, options.after)))
    .orderBy(asc(task.number))
    .limit(options.limit);
  return rows.map(({ number }) => number);
}
