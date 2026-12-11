/**
 * @file Who a call to the API acts as (decision 0081): the owner of the
 * access token in its `Authorization: Bearer` header, loaded afresh for each
 * call, so a token never does more than its owner may now. Never a session:
 * the API reads no cookie. A token is refused while the API is off, once
 * it's revoked or expired, and when its owner is deactivated or lacks the MFA
 * their role requires; every refusal looks the same to the caller.
 */
import { and, eq, gt, isNull, lt, or, sql } from 'drizzle-orm';

import { apiToken } from '@/db/schema';
import { API_TOKEN_PREFIX, type ApiScope } from '@/lib/api-tokens';
import { mustSetUpMfa } from '@/lib/authz/mfa';

import { type Actor, loadActor } from '../actor';
import type { ServiceContext } from '../context';
import { readApiEnabled } from './setting';
import { hashApiToken } from './tokens';

/** The longest token looked up: ours are 46 characters; anything far longer isn't one. */
const MAX_TOKEN_LENGTH = 100;

/** How often a token's last use is written, at most: once a minute. */
const LAST_USED_EVERY_MS = 60_000;

/** A call's token and the owner it acts as. */
export interface ApiCaller {
  /** The token's owner, as they are now, without a session. */
  actor: Actor;
  /** The token. */
  token: {
    /** Its ID, which the rate limit counts by. */
    id: string;
    /** What it may do. */
    scopes: ApiScope[];
    /** When it stops working. */
    expiresAt: Date;
  };
}

/**
 * Reads the token from an `Authorization` header: `Bearer` (in any case),
 * one space, and a token with our prefix of a sensible length.
 *
 * @param header - The header, if any.
 * @returns The token, or `null` when there's none that could be one.
 */
export function bearerToken(header: string | null): string | null {
  const match = /^bearer ([\x21-\x7e]+)$/i.exec(header ?? '');
  const token = match?.[1];
  if (!token || !token.startsWith(API_TOKEN_PREFIX) || token.length > MAX_TOKEN_LENGTH) {
    return null;
  }
  return token;
}

/**
 * Finds who a call acts as, and notes that its token was used.
 *
 * @param ctx - Service context.
 * @param header - The call's `Authorization` header.
 * @returns The caller, or `null` when the call doesn't count: no token, an unknown, revoked or
 *   expired one, the API off, or an owner who is deactivated, gone or lacks required MFA.
 */
export async function callerOf(
  ctx: ServiceContext,
  header: string | null,
): Promise<ApiCaller | null> {
  const token = bearerToken(header);
  if (!token) {
    return null;
  }
  const now = new Date();
  const [enabled, [found]] = await Promise.all([
    readApiEnabled(ctx.db),
    ctx.db
      .select({
        id: apiToken.id,
        userId: apiToken.userId,
        scopes: apiToken.scopes,
        expiresAt: apiToken.expiresAt,
      })
      .from(apiToken)
      .where(
        and(
          eq(apiToken.tokenHash, hashApiToken(token)),
          isNull(apiToken.revokedAt),
          gt(apiToken.expiresAt, now),
        ),
      ),
  ]);
  if (!enabled || !found) {
    return null;
  }
  const actor = await loadActor(ctx.db, found.userId);
  if (!actor || actor.deactivatedAt !== null || mustSetUpMfa(actor)) {
    return null;
  }
  // At most once a minute, so a busy tool doesn't write on every call.
  await ctx.db
    .update(apiToken)
    .set({ lastUsedAt: sql`now()` })
    .where(
      and(
        eq(apiToken.id, found.id),
        or(
          isNull(apiToken.lastUsedAt),
          lt(apiToken.lastUsedAt, new Date(now.getTime() - LAST_USED_EVERY_MS)),
        ),
      ),
    );
  return {
    actor,
    token: { id: found.id, scopes: found.scopes, expiresAt: found.expiresAt },
  };
}
