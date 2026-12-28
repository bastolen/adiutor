/**
 * @file Who is connected to a company's own app (decision 0106): the
 * company's Admins and staff Admins see them by name, and may disconnect
 * one, who is told by email. The staff's own apps have no such list: a staff
 * Admin sees a person's connections on that person's page.
 */
import { and, eq, isNull, not, type SQL } from 'drizzle-orm';

import { oauthApp, oauthGrant, user } from '@/db/schema';
import type { ApiScope } from '@/lib/api-tokens';
import { visibleName } from '@/lib/display-name';
import { type Paged, resolveTableState, type TableState } from '@/lib/tables/table-state';
import { APP_CONNECTIONS_TABLE, type AppConnectionSort } from '@/lib/tables/tables';

import { getGlobalPermissions, getStaffPermissionsInCompanies } from '../access';
import type { Actor } from '../actor';
import { queueSecurityNotice } from '../auth/security-notices';
import connectionLive from '../connection-live';
import type { ServiceContext } from '../context';
import { notFoundError, parseId } from '../errors';
import { orderTerms, paginate, textOrder } from '../pagination';
import { endConnections, neverExchanged } from './connections';
import { assertStillManagesApps, ownedBy, ownerToManage } from './owner';

/** Someone's connection to a company's app, as those who manage the app see it. */
export interface AppConnection {
  /** The connection's ID. */
  id: string;
  /** The person's user ID, for the link to their page, only for readers with `users:view`. */
  userId: string | null;
  /** Whether it's the reader's own: ending it tells nobody by email. */
  you: boolean;
  /** The person's name, or `null` when they have none to show: never their address. */
  name: string | null;
  /** What they allowed. */
  scopes: ApiScope[];
  /** When they connected it. */
  createdAt: Date;
  /** The end they chose, or `null` for none. */
  expiresAt: Date | null;
  /** When the app last got or used a token for it. */
  lastUsedAt: Date;
}

/**
 * The order of an app's connections.
 *
 * @param state - The table's state.
 * @returns The terms, ending with the connection's ID.
 */
function connectionOrder(state: TableState<AppConnectionSort>): SQL[] {
  const { dir } = state;
  switch (state.sort) {
    case 'connected':
      return orderTerms(dir, oauthGrant.createdAt, oauthGrant.id);
    case 'last-used':
      return orderTerms(dir, oauthGrant.lastUsedAt, oauthGrant.id);
    default:
      return orderTerms(dir, textOrder(user.name), oauthGrant.id);
  }
}

/**
 * Lists the live connections to a company's app.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:apps` in the company.
 * @param target - The app.
 * @param target.company - The company's ID or URL name.
 * @param target.app - The app's ID.
 * @param options - The table's state.
 * @returns One page of connections.
 * @throws {ServiceError} `forbidden`; `not_found` for a company the actor can't see, or an app
 *   that isn't the company's or was removed.
 */
export async function listAppConnections(
  ctx: ServiceContext,
  actor: Actor,
  target: { company: string; app: string },
  options: Partial<TableState<AppConnectionSort>> = {},
): Promise<Paged<AppConnection>> {
  const owner = await ownerToManage(ctx, actor, target.company, false);
  const [app] = await ctx.db
    .select({ id: oauthApp.id })
    .from(oauthApp)
    .where(and(eq(oauthApp.id, parseId(target.app)), ownedBy(owner), isNull(oauthApp.removedAt)));
  if (!app) {
    throw notFoundError();
  }
  const seesUsers = getGlobalPermissions(actor).has('users:view');
  const state = resolveTableState(APP_CONNECTIONS_TABLE, options);
  const where = and(eq(oauthGrant.appId, app.id), connectionLive(), not(neverExchanged()));
  const page = await paginate(
    state,
    () => ctx.db.$count(oauthGrant, where),
    (limit, offset) =>
      ctx.db
        .select({
          id: oauthGrant.id,
          userId: oauthGrant.userId,
          name: user.name,
          scopes: oauthGrant.scopes,
          createdAt: oauthGrant.createdAt,
          expiresAt: oauthGrant.expiresAt,
          lastUsedAt: oauthGrant.lastUsedAt,
        })
        .from(oauthGrant)
        .innerJoin(user, eq(user.id, oauthGrant.userId))
        .where(where)
        .orderBy(...connectionOrder(state))
        .limit(limit)
        .offset(offset),
  );
  return {
    ...page,
    items: page.items.map((row) => ({
      ...row,
      you: row.userId === actor.id,
      userId: seesUsers ? row.userId : null,
      name: visibleName(row.name),
    })),
  };
}

/**
 * Disconnects someone from a company's app. They're told by email: that an
 * Admin of the company did it, or which staff member. Disconnecting a
 * connection that has ended already changes nothing.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `company:apps` in the company.
 * @param target - The connection.
 * @param target.company - The company's ID or URL name.
 * @param target.app - The app's ID.
 * @param target.connection - The connection's ID.
 * @returns Whether it ended now.
 * @throws {ServiceError} `signed_in_as`; `forbidden`; `not_found` for a company the actor can't
 *   see, an app that isn't the company's, or a connection that isn't the app's.
 */
export async function disconnectFromApp(
  ctx: ServiceContext,
  actor: Actor,
  target: { company: string; app: string; connection: string },
): Promise<{ disconnected: boolean }> {
  const owner = await ownerToManage(ctx, actor, target.company, true);
  const appId = parseId(target.app);
  const id = parseId(target.connection);
  // A connection never changes person or app, nor an app its company, so what's read here holds.
  const [found] = await ctx.db
    .select({ userId: oauthGrant.userId })
    .from(oauthGrant)
    .innerJoin(oauthApp, eq(oauthApp.id, oauthGrant.appId))
    .where(and(eq(oauthGrant.id, id), eq(oauthGrant.appId, appId), ownedBy(owner)));
  if (!found) {
    throw notFoundError();
  }
  const result = await ctx.db.transaction(async (tx) => {
    // The person's row before the connection's, as deactivating their account takes them.
    const { users } = await assertStillManagesApps(tx, actor, owner, [found.userId]);
    // Someone who is both an Admin there and a staff Admin did it as the staff member they are.
    const staffRole = users.get(actor.id)?.platformRole ?? null;
    let reason: 'owner' | 'staff' | 'company' = 'company';
    if (found.userId === actor.id) {
      reason = 'owner';
    } else if (getStaffPermissionsInCompanies({ platformRole: staffRole }).has(owner.permission)) {
      reason = 'staff';
    }
    const ended = await endConnections(ctx, tx, [id], reason, actor.id);
    return { disconnected: ended.length > 0, userId: found.userId, reason };
  });
  if (result.disconnected && result.reason === 'staff') {
    await queueSecurityNotice(ctx.db, result.userId, 'app_disconnected', {
      staffUserId: actor.id,
      appId,
    });
  } else if (result.disconnected && result.reason === 'company') {
    await queueSecurityNotice(ctx.db, result.userId, 'app_disconnected_by_company', {
      companyId: owner.companyId,
      appId,
    });
  }
  return { disconnected: result.disconnected };
}
