/**
 * @file Whether someone gets the Reports section (decision 0101): the menu's
 * link and the dashboard's tile. The staff get it once a report has
 * something in it; until then its pages still open for them, empty.
 */
import { request } from '@/db/schema';
import { getGlobalPermissions } from '@/lib/authz/permissions';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { hasHoursToReport } from '../hours';

/**
 * Whether the Reports section shows for someone: they read the reports
 * (`reports:view`), and there is a request, of any company or internal, or
 * something in the hours report while they get that ({@link hasHoursToReport}:
 * a company may have reserved hours before its first request). It refuses no
 * one; it only answers for the actor themself.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether to show the section.
 */
export default async function showsReports(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  if (!getGlobalPermissions(actor).has('reports:view')) {
    return false;
  }
  const [found] = await ctx.db.select({ id: request.id }).from(request).limit(1);
  return found !== undefined || hasHoursToReport(ctx, actor);
}
