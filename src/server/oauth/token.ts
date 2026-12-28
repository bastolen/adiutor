/**
 * @file The token endpoint of OAuth for registered apps (decision 0086),
 * `POST /api/oauth/token`: an app exchanges its authorization code, with the
 * PKCE verifier and the same redirect address, for an access token and a
 * refresh token, and later a refresh token for new ones.
 *
 * The access token is the API's own (`api_token`, tied to the connection),
 * for an hour, so `callerOf` checks it like any other. A refresh token works
 * once: each use gives a new one, and a used one sent again ends the
 * connection, since someone copied it. A code sent a second time ends it too
 * (RFC 6749 §4.1.2). Each exchange checks again what a call does: the API
 * on, the person active without MFA left to set up, the app for them
 * (decision 0106), the connection live.
 * Errors are RFC 6749 §5.2's, without a description: their codes say it.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { apiToken, oauthCode, oauthGrant, oauthRefreshToken, user } from '@/db/schema';
import type { ApiScope } from '@/lib/api-tokens';
import { API_TOKEN_START_LENGTH } from '@/lib/api-tokens';
import { mustSetUpMfa } from '@/lib/authz/mfa';
import {
  CONNECTION_IDLE_DAYS,
  matchesAnyRedirectUri,
  OAUTH_ACCESS_TOKEN_SECONDS,
  OAUTH_REFRESH_TOKEN_PREFIX,
  parseScopeParam,
  scopeParam,
  scopesWithin,
} from '@/lib/oauth';

import { loadActor } from '../actor';
import { hashApiToken, newApiToken, readApiEnabled } from '../api';
import actorForApp from '../app-actor';
import { queueSecurityNotice } from '../auth/security-notices';
import connectionLive from '../connection-live';
import type { ServiceContext } from '../context';
import { hitRateLimit, RATE_LIMITS } from '../rate-limit';
import { authenticateClient, type OAuthClient } from './clients';
import { endConnections } from './connections';
import { hashOAuthSecret, looksLikeSecret, newRefreshToken, verifierAnswers } from './secrets';

/** The errors of the token endpoint (RFC 6749 §5.2), and two of the server's own. */
export type TokenError =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'unsupported_grant_type'
  | 'invalid_scope'
  /** The API is off, or the app's company deactivated, for now: the app should try again later, keeping its refresh token. */
  | 'temporarily_unavailable';

/** An answer of the token or revocation endpoint. */
export interface OAuthAnswer {
  /** Its HTTP status. */
  status: number;
  /** Its JSON body. */
  body: Record<string, unknown>;
  /** Its headers besides the JSON and no-store ones. */
  headers: Record<string, string>;
}

/** The HTTP status of each error. */
const ERROR_STATUS: Record<TokenError, number> = {
  invalid_request: 400,
  invalid_client: 401,
  invalid_grant: 400,
  unsupported_grant_type: 400,
  invalid_scope: 400,
  temporarily_unavailable: 503,
};

/**
 * An error answer.
 *
 * @param error - The error.
 * @param headers - More headers.
 * @returns The answer.
 */
export function oauthError(error: TokenError, headers: Record<string, string> = {}): OAuthAnswer {
  return { status: ERROR_STATUS[error], body: { error }, headers };
}

/**
 * The refusal of a client that doesn't count; one that tried `Basic` is told
 * how to authenticate (RFC 6749 §5.2).
 *
 * @param refusal - Why.
 * @param basic - Whether it sent a `Basic` header.
 * @returns The answer.
 */
export function clientRefusal(
  refusal: 'invalid_request' | 'invalid_client',
  basic: boolean,
): OAuthAnswer {
  return oauthError(
    refusal,
    refusal === 'invalid_client' && basic ? { 'WWW-Authenticate': 'Basic realm="oauth"' } : {},
  );
}

/** A connection, as the exchange needs it. */
interface Connection {
  /** Its ID. */
  id: string;
  /** Its person. */
  userId: string;
  /** Its app. */
  appId: string;
  /** What its person allowed. */
  scopes: ApiScope[];
  /** The end its person chose, or `null`. */
  expiresAt: Date | null;
  /** Whether its approval had a second step, and how. */
  mfaVerified: boolean;
  /** How. */
  mfaMethod: string | null;
}

/** The columns of {@link Connection}. */
const CONNECTION_COLUMNS = {
  id: oauthGrant.id,
  userId: oauthGrant.userId,
  appId: oauthGrant.appId,
  scopes: oauthGrant.scopes,
  expiresAt: oauthGrant.expiresAt,
  mfaVerified: oauthGrant.mfaVerified,
  mfaMethod: oauthGrant.mfaMethod,
};

/**
 * Refuses to give an app tokens for someone its calls wouldn't count for, as
 * `callerOf` checks for a call: they must be active, without MFA their role
 * requires left to set up, and the app must be for them. While the app's
 * company is deactivated the app is told to try again later, which leaves
 * its code or refresh token unused, so it goes on after a reactivation.
 *
 * @param ctx - Service context.
 * @param client - The app.
 * @param userId - The person.
 * @returns The refusal, or `null` when it may have tokens.
 */
async function personRefusal(
  ctx: ServiceContext,
  client: OAuthClient,
  userId: string,
): Promise<OAuthAnswer | null> {
  const actor = await loadActor(ctx.db, userId);
  if (!actor || actor.deactivatedAt !== null || mustSetUpMfa(actor)) {
    return oauthError('invalid_grant');
  }
  const { state } = await actorForApp(ctx.db, actor, client);
  if (state === 'paused') {
    return oauthError('temporarily_unavailable');
  }
  return state === 'ok' ? null : oauthError('invalid_grant');
}

/**
 * Locks a connection's person, first thing in an exchange. Storing a token
 * takes the same lock on them after the connection's row, while a change of
 * their roles holds them and then ends their connections: in that order the
 * two would deadlock.
 *
 * @param tx - The exchange's transaction.
 * @param userId - The person.
 */
async function lockPerson(tx: DatabaseTransaction, userId: string): Promise<void> {
  await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('key share');
}

/**
 * The earlier of two times, either of which may be missing.
 *
 * @param a - One time.
 * @param b - The other, or `null`.
 * @returns The earlier.
 */
function earlier(a: Date, b: Date | null): Date {
  return b !== null && b < a ? b : a;
}

/**
 * Gives a connection's app a new access token and refresh token, and notes
 * the connection was used, in the exchange's transaction.
 *
 * @param tx - The exchange's transaction.
 * @param client - The app.
 * @param connection - The connection.
 * @param scopes - What the access token may do: the connection's, or fewer.
 * @returns The answer.
 */
async function issueTokens(
  tx: DatabaseTransaction,
  client: OAuthClient,
  connection: Connection,
  scopes: ApiScope[],
): Promise<OAuthAnswer> {
  const now = Date.now();
  const accessEnd = earlier(
    new Date(now + OAUTH_ACCESS_TOKEN_SECONDS * 1000),
    connection.expiresAt,
  );
  const refreshEnd = earlier(
    new Date(now + CONNECTION_IDLE_DAYS * 24 * 60 * 60 * 1000),
    connection.expiresAt,
  );
  const access = newApiToken();
  const refresh = newRefreshToken();
  await tx.insert(apiToken).values({
    userId: connection.userId,
    grantId: connection.id,
    name: client.name,
    tokenHash: hashApiToken(access),
    tokenStart: access.slice(0, API_TOKEN_START_LENGTH),
    scopes,
    expiresAt: accessEnd,
    mfaVerified: connection.mfaVerified,
    mfaMethod: connection.mfaMethod,
  });
  await tx.insert(oauthRefreshToken).values({
    grantId: connection.id,
    tokenHash: hashOAuthSecret(refresh),
    expiresAt: refreshEnd,
  });
  await tx
    .update(oauthGrant)
    .set({ lastUsedAt: sql`now()` })
    .where(eq(oauthGrant.id, connection.id));
  return {
    status: 200,
    body: {
      access_token: access,
      token_type: 'Bearer',
      expires_in: Math.max(0, Math.floor((accessEnd.getTime() - now) / 1000)),
      refresh_token: refresh,
      scope: scopeParam(scopes),
    },
    headers: {},
  };
}

/**
 * Counts a token given to a connection's app against its limit.
 *
 * @param ctx - Service context.
 * @param connectionId - The connection.
 * @returns The refusal past the limit, or `null`.
 */
async function overConnectionLimit(
  ctx: ServiceContext,
  connectionId: string,
): Promise<OAuthAnswer | null> {
  const hit = await hitRateLimit(
    ctx,
    `oauth:connection:${connectionId}`,
    RATE_LIMITS.oauthTokensPerConnection,
  );
  if (hit.allowed) {
    return null;
  }
  return {
    status: 429,
    body: { error: 'temporarily_unavailable' },
    headers: { 'Retry-After': String(hit.retryAfterSeconds) },
  };
}

/**
 * Exchanges an authorization code for the first tokens.
 *
 * @param ctx - Service context.
 * @param client - The app.
 * @param form - The call's form.
 * @returns The answer.
 */
async function exchangeCode(
  ctx: ServiceContext,
  client: OAuthClient,
  form: URLSearchParams,
): Promise<OAuthAnswer> {
  const code = form.get('code');
  const redirectUri = form.get('redirect_uri');
  const verifier = form.get('code_verifier');
  if (!code || !redirectUri || !verifier) {
    return oauthError('invalid_request');
  }
  if (!looksLikeSecret(code)) {
    return oauthError('invalid_grant');
  }
  const [found] = await ctx.db
    .select({
      id: oauthCode.id,
      grantId: oauthCode.grantId,
      userId: oauthGrant.userId,
      appId: oauthGrant.appId,
      spent: sql<boolean>`${oauthCode.usedAt} is not null or ${oauthCode.expiresAt} <= now()`,
    })
    .from(oauthCode)
    .innerJoin(oauthGrant, eq(oauthGrant.id, oauthCode.grantId))
    .where(eq(oauthCode.codeHash, hashOAuthSecret(code)));
  if (!found || found.appId !== client.id) {
    return oauthError('invalid_grant');
  }
  const refused = await personRefusal(ctx, client, found.userId);
  if (refused) {
    return refused;
  }
  // Only a code that can still be used counts against the connection's limit: one sent again
  // goes straight on to end the connection, however many calls came before it.
  const limited = found.spent ? null : await overConnectionLimit(ctx, found.grantId);
  if (limited) {
    return limited;
  }
  const result = await ctx.db.transaction(async (tx) => {
    await lockPerson(tx, found.userId);
    const [held] = await tx
      .select({
        grantId: oauthCode.grantId,
        redirectUri: oauthCode.redirectUri,
        codeChallenge: oauthCode.codeChallenge,
        expired: sql<boolean>`${oauthCode.expiresAt} <= now()`,
        usedAt: oauthCode.usedAt,
      })
      .from(oauthCode)
      .where(eq(oauthCode.id, found.id))
      .for('update');
    if (!held) {
      return { answer: oauthError('invalid_grant'), reused: false };
    }
    if (held.usedAt !== null) {
      // Sent a second time: whatever it gave out may be in the wrong hands.
      const ended = await endConnections(ctx, tx, [held.grantId], 'code_reused');
      return { answer: oauthError('invalid_grant'), reused: ended.length > 0 };
    }
    if (
      held.expired ||
      held.redirectUri !== redirectUri ||
      !matchesAnyRedirectUri(client.redirectUris, redirectUri) ||
      !verifierAnswers(verifier, held.codeChallenge)
    ) {
      return { answer: oauthError('invalid_grant'), reused: false };
    }
    await tx
      .update(oauthCode)
      .set({ usedAt: sql`now()` })
      .where(eq(oauthCode.id, found.id));
    const [connection] = await tx
      .select(CONNECTION_COLUMNS)
      .from(oauthGrant)
      .where(and(eq(oauthGrant.id, held.grantId), connectionLive()))
      .for('update');
    if (!connection) {
      return { answer: oauthError('invalid_grant'), reused: false };
    }
    return {
      answer: await issueTokens(tx, client, connection, connection.scopes),
      reused: false,
    };
  });
  if (result.reused) {
    await queueSecurityNotice(ctx.db, found.userId, 'app_token_reused', { appId: client.id });
  }
  return result.answer;
}

/**
 * Gives new tokens for a refresh token, which then stops working.
 *
 * @param ctx - Service context.
 * @param client - The app.
 * @param form - The call's form.
 * @returns The answer.
 */
async function exchangeRefreshToken(
  ctx: ServiceContext,
  client: OAuthClient,
  form: URLSearchParams,
): Promise<OAuthAnswer> {
  const token = form.get('refresh_token');
  if (!token) {
    return oauthError('invalid_request');
  }
  if (!looksLikeSecret(token, OAUTH_REFRESH_TOKEN_PREFIX)) {
    return oauthError('invalid_grant');
  }
  const [found] = await ctx.db
    .select({
      id: oauthRefreshToken.id,
      grantId: oauthRefreshToken.grantId,
      userId: oauthGrant.userId,
      appId: oauthGrant.appId,
      scopes: oauthGrant.scopes,
      spent: sql<boolean>`${oauthRefreshToken.usedAt} is not null or ${oauthRefreshToken.expiresAt} <= now()`,
    })
    .from(oauthRefreshToken)
    .innerJoin(oauthGrant, eq(oauthGrant.id, oauthRefreshToken.grantId))
    .where(eq(oauthRefreshToken.tokenHash, hashOAuthSecret(token)));
  if (!found || found.appId !== client.id) {
    return oauthError('invalid_grant');
  }
  const asked = form.has('scope') ? parseScopeParam(form.get('scope')) : found.scopes;
  if (!asked || !scopesWithin(asked, found.scopes)) {
    return oauthError('invalid_scope');
  }
  const refused = await personRefusal(ctx, client, found.userId);
  if (refused) {
    return refused;
  }
  // As for codes: a refresh token used before always reaches the check that ends the connection.
  const limited = found.spent ? null : await overConnectionLimit(ctx, found.grantId);
  if (limited) {
    return limited;
  }
  const result = await ctx.db.transaction(async (tx) => {
    await lockPerson(tx, found.userId);
    const used = await tx
      .update(oauthRefreshToken)
      .set({ usedAt: sql`now()` })
      .where(
        and(
          eq(oauthRefreshToken.id, found.id),
          isNull(oauthRefreshToken.usedAt),
          sql`${oauthRefreshToken.expiresAt} > now()`,
        ),
      )
      .returning({ id: oauthRefreshToken.id });
    if (used.length === 0) {
      const [held] = await tx
        .select({ usedAt: oauthRefreshToken.usedAt })
        .from(oauthRefreshToken)
        .where(eq(oauthRefreshToken.id, found.id));
      if (held?.usedAt) {
        // Used before: someone else has a copy, so the connection ends for both.
        const ended = await endConnections(ctx, tx, [found.grantId], 'token_reused');
        return { answer: oauthError('invalid_grant'), reused: ended.length > 0 };
      }
      return { answer: oauthError('invalid_grant'), reused: false };
    }
    const [connection] = await tx
      .select(CONNECTION_COLUMNS)
      .from(oauthGrant)
      .where(and(eq(oauthGrant.id, found.grantId), connectionLive()))
      .for('update');
    if (!connection) {
      return { answer: oauthError('invalid_grant'), reused: false };
    }
    return { answer: await issueTokens(tx, client, connection, asked), reused: false };
  });
  if (result.reused) {
    await queueSecurityNotice(ctx.db, found.userId, 'app_token_reused', { appId: client.id });
  }
  return result.answer;
}

/**
 * Answers a call to the token endpoint.
 *
 * @param ctx - Service context.
 * @param form - The call's form (`application/x-www-form-urlencoded`).
 * @param authorization - Its `Authorization` header.
 * @returns The answer: tokens, or an error.
 */
export async function answerTokenRequest(
  ctx: ServiceContext,
  form: URLSearchParams,
  authorization: string | null,
): Promise<OAuthAnswer> {
  const authenticated = await authenticateClient(ctx, form, authorization);
  if ('refusal' in authenticated) {
    return clientRefusal(authenticated.refusal, authenticated.basic);
  }
  const { client } = authenticated;
  const grantType = form.getAll('grant_type');
  if (grantType.length !== 1) {
    return oauthError('invalid_request');
  }
  if (grantType[0] !== 'authorization_code' && grantType[0] !== 'refresh_token') {
    return oauthError('unsupported_grant_type');
  }
  // Each parameter at most once (RFC 6749 §3.2).
  if (new Set(form.keys()).size !== [...form.keys()].length) {
    return oauthError('invalid_request');
  }
  if (!(await readApiEnabled(ctx.db))) {
    return oauthError('temporarily_unavailable');
  }
  return grantType[0] === 'authorization_code'
    ? exchangeCode(ctx, client, form)
    : exchangeRefreshToken(ctx, client, form);
}
