/**
 * @file Connections (decision 0086): a person's approval of an app, which
 * the app acts as them through. A person sees and disconnects their own;
 * staff Admins see and disconnect anyone's, and the person is told. A
 * connection also ends at the end its person chose, after 90 days without
 * use, and with what ends it from elsewhere ({@link endConnections}: the
 * app's removal, the account's deactivation, a promotion, a code or refresh
 * token used twice). An ended one keeps its row.
 */
import { and, desc, eq, inArray, isNull, not, type SQL, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { company, oauthApp, oauthCode, oauthGrant } from '@/db/schema';
import type { ApiScope } from '@/lib/api-tokens';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import { queueSecurityNotice } from '../auth/security-notices';
import connectionLive, { connectionCompany } from '../connection-live';
import type { ServiceContext } from '../context';
import { notFoundError, parseId } from '../errors';

/** Why a connection ended, as its audit event says. */
export type ConnectionEndReason =
  /** Its person disconnected it. */
  | 'owner'
  /** A staff Admin disconnected it. */
  | 'staff'
  /** An Admin of the company its app belongs to disconnected it (decision 0106). */
  | 'company'
  /** Its app was removed. */
  | 'app_removed'
  /** Its app may no longer ask for a scope it had. */
  | 'scopes_narrowed'
  /** Its app was made for the staff alone, and its person isn't on it. */
  | 'audience_narrowed'
  /** Its person's account was deactivated. */
  | 'deactivated'
  /** Its person was promoted to a role whose MFA its second step doesn't count for. */
  | 'mfa_required'
  /** Its person left the company its app belongs to. */
  | 'left_company'
  /** Its person left the staff, whom its app is for. */
  | 'no_longer_staff'
  /** Its authorization code was sent twice. */
  | 'code_reused'
  /** Its authorization code expired without being exchanged: it never gave out a token. */
  | 'code_unused'
  /** A refresh token of it was sent again after it was used: it was copied. */
  | 'token_reused'
  /** Its app revoked its refresh token (RFC 7009), e.g. when the person signed out of it. */
  | 'app';

/** A connection as its person and staff Admins see it. */
export interface ConnectionView {
  /** Its ID. */
  id: string;
  /** The app's ID. */
  appId: string;
  /** The app's name. */
  appName: string;
  /** The company whose own app it is (decision 0106), by name, or `null` for the staff's. */
  company: string | null;
  /** What the person allowed. */
  scopes: ApiScope[];
  /** When they approved it. */
  createdAt: Date;
  /** The end they chose, or `null` for none. */
  expiresAt: Date | null;
  /** When the app last got or used a token for it. */
  lastUsedAt: Date;
}

/** The columns of {@link ConnectionView}. */
const VIEW_COLUMNS = {
  id: oauthGrant.id,
  appId: oauthGrant.appId,
  appName: oauthApp.name,
  company: company.name,
  scopes: oauthGrant.scopes,
  createdAt: oauthGrant.createdAt,
  expiresAt: oauthGrant.expiresAt,
  lastUsedAt: oauthGrant.lastUsedAt,
};

/**
 * Whether a connection's authorization code expired without being exchanged,
 * so it never gave out a token (the app failed or gave up): it neither shows
 * nor counts toward the most a person may have, and the retention job ends it
 * ({@link endUnexchangedConnections}). Each connection has one code, kept a day
 * past its expiry, so a connection whose code was used, or is gone, never
 * matches. The connection is named in full: a bare column would be the code's.
 *
 * @returns The condition, for a query on `oauth_grant`.
 */
export function neverExchanged(): SQL {
  return sql`exists (
    select 1 from ${oauthCode}
    where ${oauthCode.grantId} = ${sql.identifier('oauth_grant')}.${sql.identifier('id')}
      and ${oauthCode.usedAt} is null
      and ${oauthCode.expiresAt} <= now()
  )`;
}

/**
 * Lists a person's live connections, newest first. Those with an app of a
 * company that's being deleted are left out: the company is "not found" for
 * everyone from then on, and they go with it.
 *
 * @param db - Database client.
 * @param userId - Whose.
 * @returns The connections.
 */
async function connectionsOf(db: DatabaseOrTransaction, userId: string): Promise<ConnectionView[]> {
  return db
    .select(VIEW_COLUMNS)
    .from(oauthGrant)
    .innerJoin(oauthApp, eq(oauthApp.id, oauthGrant.appId))
    .leftJoin(company, eq(company.id, oauthApp.companyId))
    .where(
      and(
        eq(oauthGrant.userId, userId),
        connectionLive(),
        not(neverExchanged()),
        isNull(company.deletionStartedAt),
      ),
    )
    .orderBy(desc(oauthGrant.createdAt), desc(oauthGrant.id));
}

/**
 * Lists the actor's own live connections, newest first. A staff member signed
 * in as the user reads them too, as on the user's page.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns The connections.
 */
export async function listOwnConnections(
  ctx: ServiceContext,
  actor: Actor,
): Promise<ConnectionView[]> {
  return connectionsOf(ctx.db, actor.id);
}

/**
 * Lists a user's live connections, for the user's page.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `users:manage` (staff Admins).
 * @param userId - The user.
 * @returns The connections.
 * @throws {ServiceError} `forbidden`; `not_found` for an ID that isn't one.
 */
export async function listUserConnections(
  ctx: ServiceContext,
  actor: Actor,
  userId: string,
): Promise<ConnectionView[]> {
  assertPermission(getGlobalPermissions(actor), 'users:manage');
  return connectionsOf(ctx.db, parseId(userId));
}

/**
 * Ends connections that are still live, with an audit event each, in a
 * change's transaction. One query at a time: the transaction's one
 * connection can't run them in parallel.
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The change's transaction.
 * @param ids - The connections.
 * @param reason - Why.
 * @param by - Who ended them, for a reason that's someone's doing.
 * @returns The ones ended now, with their person and app.
 */
export async function endConnections(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  ids: readonly string[],
  reason: ConnectionEndReason,
  by: string | null = null,
): Promise<{ id: string; userId: string; appId: string }[]> {
  if (ids.length === 0) {
    return [];
  }
  const ended = await tx
    .update(oauthGrant)
    .set({ revokedAt: sql`now()`, revokedBy: by })
    .where(and(inArray(oauthGrant.id, ids), connectionLive()))
    .returning({
      id: oauthGrant.id,
      userId: oauthGrant.userId,
      appId: oauthGrant.appId,
      companyId: connectionCompany(),
    });
  for (const connection of ended) {
    // eslint-disable-next-line no-await-in-loop -- One at a time on the change's transaction, whose connection runs one query at once.
    await recordEvent(
      ctx,
      {
        action: 'oauth_grant_revoked',
        actorUserId: by,
        targetUserId: connection.userId,
        companyId: connection.companyId,
        details: { connection: connection.id, app: connection.appId, reason },
      },
      tx,
    );
  }
  return ended;
}

/**
 * Ends the live connections whose code expired without being exchanged
 * ({@link neverExchanged}), each with its audit event. Their person isn't
 * told: nothing was given out, and the app that asked has failed already.
 *
 * @param ctx - Service context.
 * @returns How many ended.
 */
export async function endUnexchangedConnections(ctx: ServiceContext): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    const unexchanged = await tx
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(and(connectionLive(), neverExchanged()))
      .for('update');
    const ended = await endConnections(
      ctx,
      tx,
      unexchanged.map(({ id }) => id),
      'code_unused',
    );
    return ended.length;
  });
}

/**
 * Disconnects an app: its person may always, and staff Admins
 * (`users:manage`) anyone's, which the person is told of. Disconnecting one
 * that has ended already changes nothing. Its row is kept, with who ended it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param connectionId - The connection's ID.
 * @returns Whether it ended now.
 * @throws {ServiceError} `signed_in_as`; `not_found` for a connection that isn't the actor's
 *   (unless they're a staff Admin) or doesn't exist.
 */
export async function disconnect(
  ctx: ServiceContext,
  actor: Actor,
  connectionId: string,
): Promise<{ disconnected: boolean }> {
  assertNotSignedInAs(actor);
  const id = parseId(connectionId);
  const managesUsers = getGlobalPermissions(actor).has('users:manage');
  const result = await ctx.db.transaction(async (tx) => {
    const [found] = await tx
      .select({ userId: oauthGrant.userId, appId: oauthGrant.appId })
      .from(oauthGrant)
      .where(eq(oauthGrant.id, id))
      .for('update');
    if (!found || (found.userId !== actor.id && !managesUsers)) {
      throw notFoundError();
    }
    const own = found.userId === actor.id;
    const ended = await endConnections(ctx, tx, [id], own ? 'owner' : 'staff', actor.id);
    return { disconnected: ended.length > 0, ...found, own };
  });
  if (result.disconnected && !result.own) {
    await queueSecurityNotice(ctx.db, result.userId, 'app_disconnected', {
      staffUserId: actor.id,
      appId: result.appId,
    });
  }
  return { disconnected: result.disconnected };
}
