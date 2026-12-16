/**
 * @file What `GET /api/v1/me` answers (decision 0081): who the token acts as
 * (their name, staff role and the companies they belong to), what the
 * token may do until when, and the app it was given to through OAuth
 * (decision 0086). Never an address: a tool knows its own owner by
 * this, not by their sign-in.
 */
import { asc, inArray } from 'drizzle-orm';
import type { z } from 'zod';

import { company } from '@/db/schema';
import type { CompanyRole } from '@/lib/authz/roles';
import { defined } from '@/lib/defined';

import type { ServiceContext } from '../context';
import type { ApiCaller } from './authenticate';
import type { meSchema } from './schemas';

/**
 * Describes the caller.
 *
 * @param ctx - Service context.
 * @param caller - The caller.
 * @param caller.actor - The token's owner.
 * @param caller.token - The token.
 * @returns The answer.
 */
export default async function describeCaller(
  ctx: ServiceContext,
  { actor, token }: ApiCaller,
): Promise<z.input<typeof meSchema>> {
  const ids = Object.keys(actor.memberships);
  const companies =
    ids.length === 0
      ? []
      : await ctx.db
          .select({ id: company.id, name: company.name })
          .from(company)
          .where(inArray(company.id, ids))
          .orderBy(asc(company.name), asc(company.id));
  return {
    data: {
      user: {
        id: actor.id,
        name: actor.name,
        staffRole: actor.platformRole,
        companies: companies.map(({ id, name }) => ({
          id,
          name,
          role: defined<CompanyRole>(actor.memberships[id], 'the membership'),
        })),
      },
      token: {
        scopes: token.scopes,
        expiresAt: token.expiresAt.toISOString(),
        app: token.app === null ? null : { name: token.app.name },
      },
    },
  };
}
