/**
 * @file Whether someone gets the Projects section (decision 0088): the
 * sidebar's link and the dashboard's tile. Nobody gets it while projects are
 * off. The staff who manage projects always get it, so they can create the
 * first one; everyone else gets it once they see a project that's worked on.
 * A project that's archived alone doesn't keep the section, though its page
 * still opens.
 */
import { and, isNull } from 'drizzle-orm';

import { project } from '@/db/schema';

import { getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { visibleProjects } from './access';
import { readProjectsEnabled } from './setting';

/**
 * Whether the Projects section shows for someone: projects are on, and they
 * manage projects or see one that isn't archived. It refuses no one; it only
 * answers for the actor themself.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether to show the section.
 */
export default async function showsProjects(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  if (!(await readProjectsEnabled(ctx.db))) {
    return false;
  }
  if (getGlobalPermissions(actor).has('projects:manage')) {
    return true;
  }
  const [found] = await ctx.db
    .select({ id: project.id })
    .from(project)
    .where(and(visibleProjects(actor), isNull(project.archivedAt)))
    .limit(1);
  return found !== undefined;
}
