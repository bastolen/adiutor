/**
 * @file The projects a copy of a company's data goes through (decisions 0102
 * and 0103): the ones the company has access to, as the copy's reader sees
 * them, archived ones too, a few at a time by key. Nothing while projects are
 * turned off. Nothing outside this folder reads `project` itself, so this is
 * how the copy learns which projects it holds.
 */
import { and, asc, eq, gt, type SQL } from 'drizzle-orm';

import { project, projectCompany } from '@/db/schema';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { visibleProjects } from './access';
import { readProjectsEnabled } from './setting';

/**
 * Lists the keys of the projects a company has access to that a copy's
 * reader sees, in order of key.
 *
 * @param ctx - Service context.
 * @param reader - The copy's reader (`copyReader`): an Admin of the company, or a staff Admin.
 * @param input - Which ones.
 * @param input.companyId - The company the copy is of.
 * @param input.after - The key to go on after; `null` starts with the first.
 * @param input.limit - How many at most.
 * @returns The keys; none while projects are turned off.
 */
export default async function companyProjectKeys(
  ctx: ServiceContext,
  reader: Actor,
  input: { companyId: string; after: string | null; limit: number },
): Promise<string[]> {
  if (!(await readProjectsEnabled(ctx.db))) {
    return [];
  }
  const conditions: SQL[] = [
    visibleProjects(reader),
    eq(projectCompany.companyId, input.companyId),
  ];
  if (input.after !== null) {
    conditions.push(gt(project.key, input.after));
  }
  const rows = await ctx.db
    .select({ key: project.key })
    .from(project)
    .innerJoin(projectCompany, eq(projectCompany.projectId, project.id))
    .where(and(...conditions))
    .orderBy(asc(project.key))
    .limit(input.limit);
  return rows.map(({ key }) => key);
}
