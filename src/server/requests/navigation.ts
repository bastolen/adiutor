/**
 * @file Whether someone gets the Requests section (decision 0101): the
 * menu's link and the dashboard's tile. Whoever may raise a request
 * somewhere always gets it, so they can raise the first one; everyone else
 * (a Watcher, Finance) gets it once there is a request they may see. Someone
 * in no active company does neither, so they don't. The list itself still
 * opens for everyone signed in.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';

import { company, request } from '@/db/schema';
import { getInternalRequestPermissions, getPermissions } from '@/lib/authz/permissions';

import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { requestScope, visibleRequests } from './access';

/**
 * Whether someone may raise a request in one of their own companies, by
 * their role there, while it's active.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether they may.
 */
async function raisesInOwnCompany(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  const raisesIn = Object.entries(actor.memberships)
    .filter(([, companyRole]) =>
      getPermissions({ platformRole: null, companyRole, company: { deactivated: false } }).has(
        'requests:contribute',
      ),
    )
    .map(([companyId]) => companyId);
  if (raisesIn.length === 0) {
    return false;
  }
  const [found] = await ctx.db
    .select({ id: company.id })
    .from(company)
    .where(and(inArray(company.id, raisesIn), isNull(company.deactivatedAt)))
    .limit(1);
  return found !== undefined;
}

/**
 * Whether the Requests section shows for someone: they may raise a request
 * (the staff who work on requests an internal one, whatever companies there
 * are; an Admin or Client one in an active company of theirs), or there is
 * one they may see, in any status. It refuses no one; it only answers for
 * the actor themself.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns Whether to show the section.
 */
export default async function showsRequests(ctx: ServiceContext, actor: Actor): Promise<boolean> {
  if (getInternalRequestPermissions(actor).has('requests:contribute')) {
    return true;
  }
  if (await raisesInOwnCompany(ctx, actor)) {
    return true;
  }
  const [found] = await ctx.db
    .select({ id: request.id })
    .from(request)
    .leftJoin(company, eq(company.id, request.companyId))
    .where(visibleRequests(requestScope(actor)))
    .limit(1);
  return found !== undefined;
}
