/**
 * @file Revoking a person's access tokens for the API (decision 0081) as
 * part of a change to their account: deactivating it, or a promotion to a
 * role that requires MFA, which revokes the tokens whose second step doesn't
 * count for the new role, as it ends such sessions. Each revoked token is
 * audited. Kept here, with the other sign-in changes, so the account services
 * use it without importing the API.
 */
import { and, gt, inArray, isNull, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { apiToken } from '@/db/schema';
import { isSessionMfaVerified, type MfaRole } from '@/lib/authz/mfa';

import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';

/** Why tokens are revoked with a change to the account. */
export type TokenRevocationReason = 'deactivated' | 'mfa_required';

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
 * The tokens of some people that are in use.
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
        isNull(apiToken.revokedAt),
        gt(apiToken.expiresAt, sql`now()`),
      ),
    );
}

/**
 * Revokes every token of an account that's being deactivated, whoever
 * deactivates it: reactivating it never brings them back.
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The deactivation's transaction.
 * @param userId - The account.
 * @returns How many were revoked.
 */
export async function revokeTokensOfDeactivated(
  ctx: Pick<ServiceContext, 'db' | 'requestInfo'>,
  tx: DatabaseOrTransaction,
  userId: string,
): Promise<number> {
  const tokens = await tokensInUse(tx, [userId]);
  return revokeTokens(
    ctx,
    tx,
    tokens.map(({ id }) => id),
    'deactivated',
  );
}

/**
 * Revokes the tokens of people promoted to a role that requires MFA whose
 * second step doesn't count for it (`isSessionMfaVerified`, as for their
 * sessions).
 *
 * @param ctx - Service context (for the audit log).
 * @param tx - The promotion's transaction.
 * @param promoted - Each promoted person's new MFA role, by user ID.
 * @returns How many were revoked.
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
  return revokeTokens(
    ctx,
    tx,
    weaker.map(({ id }) => id),
    'mfa_required',
  );
}
