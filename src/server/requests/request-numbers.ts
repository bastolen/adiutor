/**
 * @file The numbers of a company's requests, in order, for something that
 * goes through all of them a few at a time (a copy of the company's data,
 * decision 0102).
 */
import { and, asc, eq, gt } from 'drizzle-orm';

import { company, request } from '@/db/schema';

import { getCompanyAccess } from '../access';
import type { Actor } from '../actor';
import type { ServiceContext } from '../context';
import { notFoundError } from '../errors';
import { requestScope, visibleRequests } from './access';

/**
 * Lists the numbers of the requests of a company that the reader sees,
 * whatever their status, the lowest first.
 *
 * @param ctx - Service context.
 * @param actor - The reader; needs `requests:view` in the company.
 * @param options - Which ones.
 * @param options.company - The company's ID.
 * @param options.after - The number to go on after; 0 starts with the first.
 * @param options.limit - How many at most.
 * @returns The numbers.
 * @throws {ServiceError} `not_found` if the company or its requests aren't visible.
 */
export default async function listRequestNumbers(
  ctx: ServiceContext,
  actor: Actor,
  options: { company: string; after: number; limit: number },
): Promise<number[]> {
  const access = await getCompanyAccess(ctx.db, actor, options.company);
  if (!access.permissions.has('requests:view')) {
    throw notFoundError();
  }
  const rows = await ctx.db
    .select({ number: request.number })
    .from(request)
    .leftJoin(company, eq(company.id, request.companyId))
    .where(
      and(
        visibleRequests(requestScope(actor)),
        eq(request.companyId, access.company.id),
        gt(request.number, options.after),
      ),
    )
    .orderBy(asc(request.number))
    .limit(options.limit);
  return rows.map(({ number }) => number);
}
