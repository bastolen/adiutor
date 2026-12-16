/**
 * @file The revocation endpoint of OAuth for registered apps (decision 0086,
 * RFC 7009), `POST /api/oauth/revoke`: an app ends a token it was given, e.g.
 * when its person signs out of it. A refresh token ends its whole
 * connection; an access token only itself. A token that isn't the app's, or
 * isn't one at all, changes nothing, and the answer is the same: only the
 * client's own faults are refused.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';

import { apiToken, oauthGrant, oauthRefreshToken } from '@/db/schema';
import { API_TOKEN_PREFIX } from '@/lib/api-tokens';
import { OAUTH_REFRESH_TOKEN_PREFIX } from '@/lib/oauth';

import { hashApiToken } from '../api';
import type { ServiceContext } from '../context';
import { authenticateClient, type OAuthClient } from './clients';
import { endConnections } from './connections';
import { hashOAuthSecret, looksLikeSecret } from './secrets';
import { clientRefusal, type OAuthAnswer, oauthError } from './token';

/**
 * Ends the connection of one of the app's refresh tokens.
 *
 * @param ctx - Service context.
 * @param client - The app.
 * @param token - The refresh token.
 */
async function revokeRefreshToken(
  ctx: ServiceContext,
  client: OAuthClient,
  token: string,
): Promise<void> {
  const [found] = await ctx.db
    .select({ grantId: oauthRefreshToken.grantId })
    .from(oauthRefreshToken)
    .innerJoin(oauthGrant, eq(oauthGrant.id, oauthRefreshToken.grantId))
    .where(
      and(eq(oauthRefreshToken.tokenHash, hashOAuthSecret(token)), eq(oauthGrant.appId, client.id)),
    );
  if (found) {
    await ctx.db.transaction((tx) => endConnections(ctx, tx, [found.grantId], 'app'));
  }
}

/**
 * Revokes one of the app's access tokens.
 *
 * @param ctx - Service context.
 * @param client - The app.
 * @param token - The access token.
 */
async function revokeAccessToken(
  ctx: ServiceContext,
  client: OAuthClient,
  token: string,
): Promise<void> {
  await ctx.db
    .update(apiToken)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(apiToken.tokenHash, hashApiToken(token)),
        isNull(apiToken.revokedAt),
        sql`${apiToken.grantId} in (select ${oauthGrant.id} from ${oauthGrant} where ${oauthGrant.appId} = ${client.id})`,
      ),
    );
}

/**
 * Answers a call to the revocation endpoint.
 *
 * @param ctx - Service context.
 * @param form - The call's form (`application/x-www-form-urlencoded`).
 * @param authorization - Its `Authorization` header.
 * @returns The answer: an empty 200, or the client's fault.
 */
export default async function answerRevokeRequest(
  ctx: ServiceContext,
  form: URLSearchParams,
  authorization: string | null,
): Promise<OAuthAnswer> {
  const authenticated = await authenticateClient(ctx, form, authorization);
  if ('refusal' in authenticated) {
    return clientRefusal(authenticated.refusal, authenticated.basic);
  }
  const tokens = form.getAll('token');
  if (tokens.length !== 1) {
    return oauthError('invalid_request');
  }
  const [token = ''] = tokens;
  if (looksLikeSecret(token, OAUTH_REFRESH_TOKEN_PREFIX)) {
    await revokeRefreshToken(ctx, authenticated.client, token);
  } else if (looksLikeSecret(token, API_TOKEN_PREFIX)) {
    await revokeAccessToken(ctx, authenticated.client, token);
  }
  return { status: 200, body: {}, headers: {} };
}
