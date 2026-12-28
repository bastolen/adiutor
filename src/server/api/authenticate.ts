/**
 * @file Who a call to the API acts as (decision 0081): the owner of the
 * access token in its `Authorization: Bearer` header, loaded afresh for each
 * call, so a token never does more than its owner may now. Never a session:
 * the API reads no cookie. A token is refused while the API is off, once
 * it's revoked or expired, and when its owner is deactivated or lacks the MFA
 * their role requires; an app's token (decision 0086) also once its
 * connection has ended or its app was removed, and while the app isn't for its
 * owner (decision 0106). A company's app acts as its owner in that company
 * alone. Every refusal looks the same to the caller.
 */
import { and, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';

import { apiToken, oauthApp, oauthGrant } from '@/db/schema';
import { API_TOKEN_PREFIX, type ApiScope } from '@/lib/api-tokens';
import { mustSetUpMfa } from '@/lib/authz/mfa';

import { type Actor, loadActor } from '../actor';
import actorForApp from '../app-actor';
import connectionLive from '../connection-live';
import type { ServiceContext } from '../context';
import { readApiEnabled } from './setting';
import { hashApiToken } from './tokens';

/** The longest token looked up: ours are 46 characters; anything far longer isn't one. */
const MAX_TOKEN_LENGTH = 100;

/** How often a token's last use is written, at most: once a minute. */
const LAST_USED_EVERY_MS = 60_000;

/** A call's token and the owner it acts as. */
export interface ApiCaller {
  /**
   * The token's owner, as they are now, without a session; for a company's app, only as someone
   * at that company (`actorForApp`).
   */
  actor: Actor;
  /** The token. */
  token: {
    /** Its ID, which the rate limit counts by. */
    id: string;
    /** What it may do. */
    scopes: ApiScope[];
    /** When it stops working. */
    expiresAt: Date;
    /**
     * The connection an app got it for, or `null` for a personal token: an app's rate limits and
     * `Idempotency-Key`s count per connection, across the tokens it gets.
     */
    grantId: string | null;
    /** The app it was given to, or `null` for a personal token. */
    app: { id: string; name: string } | null;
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
 *   expired one, the API off, an owner who is deactivated, gone or lacks required MFA, or an
 *   app that isn't for them or whose company is deactivated.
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
        grantId: apiToken.grantId,
        appId: oauthApp.id,
        appName: oauthApp.name,
        audience: oauthApp.audience,
        companyId: oauthApp.companyId,
      })
      .from(apiToken)
      .leftJoin(oauthGrant, eq(oauthGrant.id, apiToken.grantId))
      .leftJoin(oauthApp, eq(oauthApp.id, oauthGrant.appId))
      .where(
        and(
          eq(apiToken.tokenHash, hashApiToken(token)),
          isNull(apiToken.revokedAt),
          gt(apiToken.expiresAt, now),
          // An app's token only while its connection is live and its app registered.
          or(
            isNull(apiToken.grantId),
            and(isNotNull(oauthGrant.id), connectionLive(), isNull(oauthApp.removedAt)),
          ),
        ),
      ),
  ]);
  if (!enabled || !found) {
    return null;
  }
  const owner = await loadActor(ctx.db, found.userId);
  if (!owner || owner.deactivatedAt !== null || mustSetUpMfa(owner)) {
    return null;
  }
  let actor = owner;
  if (found.grantId !== null) {
    const asApp =
      found.audience === null
        ? null
        : await actorForApp(ctx.db, owner, {
            audience: found.audience,
            companyId: found.companyId,
          });
    if (asApp?.state !== 'ok') {
      return null;
    }
    actor = asApp.actor;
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
  if (found.grantId !== null) {
    // The connection's use, which keeps it from ending unused; likewise at most once a minute.
    await ctx.db
      .update(oauthGrant)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(oauthGrant.id, found.grantId),
          lt(oauthGrant.lastUsedAt, new Date(now.getTime() - LAST_USED_EVERY_MS)),
        ),
      );
  }
  return {
    actor,
    token: {
      id: found.id,
      scopes: found.scopes,
      expiresAt: found.expiresAt,
      grantId: found.grantId,
      app:
        found.grantId !== null && found.appId !== null && found.appName !== null
          ? { id: found.appId, name: found.appName }
          : null,
    },
  };
}
