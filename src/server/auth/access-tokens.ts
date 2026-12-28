/**
 * @file Revoking a person's access tokens for the API (decision 0081) and
 * ending their apps' connections (decision 0086) as part of a change to their
 * account: deactivating it, or a promotion to a role that requires MFA, which
 * revokes the tokens and ends the connections whose second step doesn't count
 * for the new role, as it ends such sessions; or losing a role, which ends the
 * connections of apps that aren't for them any more (decision 0106). Each is
 * audited. Kept here, with
 * the other sign-in changes, so the account services use it without importing
 * the API or OAuth. An app's own access tokens follow their connection.
 */
import { and, eq, gt, inArray, isNull, ne, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { apiToken, membership, oauthApp, oauthGrant, user } from '@/db/schema';
import { isSessionMfaVerified, type MfaRole } from '@/lib/authz/mfa';
import { isAppFor } from '@/lib/oauth';

import { recordEvent } from '../audit';
import connectionLive, { connectionCompany } from '../connection-live';
import type { ServiceContext } from '../context';

/** Why tokens are revoked with a change to the account. */
export type TokenRevocationReason = 'deactivated' | 'mfa_required';

/** Why connections end with a change to the account: as tokens, or their app isn't for them now. */
type ConnectionEnd = TokenRevocationReason | 'left_company' | 'no_longer_staff';

/**
 * Revokes tokens in use, one audit event each, in the change's transaction.
 * One query at a time: the transaction's one connection can't run them in parallel.
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The change's transaction.
 * @param ids - The tokens.
 * @param reason - Why.
 * @returns How many were revoked.
 */
async function revokeTokens(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  ids: readonly string[],
  reason: TokenRevocationReason,
): Promise<number> {
  if (ids.length === 0) {
    return 0;
  }
  const revoked = await tx
    .update(apiToken)
    .set({ revokedAt: sql`now()` })
    .where(and(inArray(apiToken.id, ids), isNull(apiToken.revokedAt)))
    .returning({ id: apiToken.id, userId: apiToken.userId, name: apiToken.name });
  for (const token of revoked) {
    // eslint-disable-next-line no-await-in-loop -- One at a time on the change's transaction, whose connection runs one query at once.
    await recordEvent(
      ctx,
      {
        action: 'api_token_revoked',
        targetUserId: token.userId,
        details: { token: token.id, name: token.name, reason },
      },
      tx,
    );
  }
  return revoked.length;
}

/**
 * Ends live connections, one audit event each, in the change's transaction.
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The change's transaction.
 * @param ids - The connections.
 * @param reason - Why.
 * @returns How many ended.
 */
async function endConnections(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  ids: readonly string[],
  reason: ConnectionEnd,
): Promise<number> {
  if (ids.length === 0) {
    return 0;
  }
  const ended = await tx
    .update(oauthGrant)
    .set({ revokedAt: sql`now()` })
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
        targetUserId: connection.userId,
        companyId: connection.companyId,
        details: { connection: connection.id, app: connection.appId, reason },
      },
      tx,
    );
  }
  return ended.length;
}

/**
 * The personal tokens of some people that are in use; an app's tokens follow their connection.
 *
 * @param tx - The change's transaction.
 * @param userIds - The people.
 * @returns Their tokens, with how they were made.
 */
function tokensInUse(tx: DatabaseOrTransaction, userIds: readonly string[]) {
  return tx
    .select({
      id: apiToken.id,
      userId: apiToken.userId,
      mfaVerified: apiToken.mfaVerified,
      mfaMethod: apiToken.mfaMethod,
    })
    .from(apiToken)
    .where(
      and(
        inArray(apiToken.userId, userIds),
        isNull(apiToken.grantId),
        isNull(apiToken.revokedAt),
        gt(apiToken.expiresAt, sql`now()`),
      ),
    );
}

/**
 * The live connections of some people.
 *
 * @param tx - The change's transaction.
 * @param userIds - The people.
 * @returns Their connections, with how they were approved.
 */
function connectionsOf(tx: DatabaseOrTransaction, userIds: readonly string[]) {
  return tx
    .select({
      id: oauthGrant.id,
      userId: oauthGrant.userId,
      mfaVerified: oauthGrant.mfaVerified,
      mfaMethod: oauthGrant.mfaMethod,
    })
    .from(oauthGrant)
    .where(and(inArray(oauthGrant.userId, userIds), connectionLive()));
}

/**
 * Revokes every token of an account that's being deactivated, and ends its
 * apps' connections, whoever deactivates it: reactivating it never brings
 * them back.
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The deactivation's transaction.
 * @param userId - The account.
 * @returns How many tokens were revoked and connections ended.
 */
export async function revokeTokensOfDeactivated(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  userId: string,
): Promise<number> {
  const tokens = await tokensInUse(tx, [userId]);
  const revoked = await revokeTokens(
    ctx,
    tx,
    tokens.map(({ id }) => id),
    'deactivated',
  );
  const connections = await connectionsOf(tx, [userId]);
  return (
    revoked +
    (await endConnections(
      ctx,
      tx,
      connections.map(({ id }) => id),
      'deactivated',
    ))
  );
}

/**
 * Revokes the tokens, and ends the apps' connections, of people promoted to a
 * role that requires MFA whose second step doesn't count for it
 * (`isSessionMfaVerified`, as for their sessions).
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The promotion's transaction.
 * @param promoted - Each promoted person's new MFA role, by user ID.
 * @returns How many tokens were revoked and connections ended.
 */
export async function revokeTokensWithoutMfa(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  promoted: ReadonlyMap<string, MfaRole | null>,
): Promise<number> {
  const tokens = await tokensInUse(tx, [...promoted.keys()]);
  const weaker = tokens.filter(
    (token) => !isSessionMfaVerified(token, promoted.get(token.userId) ?? null),
  );
  const revoked = await revokeTokens(
    ctx,
    tx,
    weaker.map(({ id }) => id),
    'mfa_required',
  );
  const connections = await connectionsOf(tx, [...promoted.keys()]);
  const weakerConnections = connections.filter(
    (connection) => !isSessionMfaVerified(connection, promoted.get(connection.userId) ?? null),
  );
  return (
    revoked +
    (await endConnections(
      ctx,
      tx,
      weakerConnections.map(({ id }) => id),
      'mfa_required',
    ))
  );
}

/**
 * Ends someone's connections to the apps that aren't for them any more, once
 * they've left the staff (its staff-only apps) or a company (its own apps),
 * in that change's transaction and after it, with their row locked. It's
 * tidiness: such an app is refused at every call already (`actorForApp`), but
 * getting the role back never brings its connection back.
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The change's transaction.
 * @param userId - The person.
 * @returns How many connections ended.
 */
export async function endConnectionsOutsideAudience(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  userId: string,
): Promise<number> {
  const narrowed = await tx
    .select({ id: oauthGrant.id, audience: oauthApp.audience, companyId: oauthApp.companyId })
    .from(oauthGrant)
    .innerJoin(oauthApp, eq(oauthApp.id, oauthGrant.appId))
    .where(and(eq(oauthGrant.userId, userId), ne(oauthApp.audience, 'everyone'), connectionLive()));
  if (narrowed.length === 0) {
    return 0;
  }
  const [person] = await tx
    .select({ platformRole: user.platformRole })
    .from(user)
    .where(eq(user.id, userId));
  const roles = await tx
    .select({ companyId: membership.companyId, role: membership.role })
    .from(membership)
    .where(eq(membership.userId, userId));
  const now = {
    platformRole: person?.platformRole ?? null,
    memberships: Object.fromEntries(roles.map(({ companyId, role }) => [companyId, role])),
  };
  const outside = narrowed.filter((app) => !isAppFor(app, now));
  const left = outside.filter(({ audience }) => audience === 'company').map(({ id }) => id);
  const offStaff = outside.filter(({ audience }) => audience === 'staff').map(({ id }) => id);
  return (
    (await endConnections(ctx, tx, left, 'left_company')) +
    (await endConnections(ctx, tx, offStaff, 'no_longer_staff'))
  );
}
