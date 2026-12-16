/**
 * @file When a connection is live (decision 0086): what an app's access and
 * refresh tokens need, which the API's call check, the OAuth module and the
 * account rules that end connections all share.
 */
import { and, gt, isNull, or, type SQL, sql } from 'drizzle-orm';

import { oauthGrant } from '@/db/schema';
import { CONNECTION_IDLE_DAYS } from '@/lib/oauth';

/**
 * Whether a connection is live: not revoked, before the end its person chose,
 * and used within the last {@link CONNECTION_IDLE_DAYS} days.
 *
 * @returns The condition, on `oauth_grant`.
 */
export default function connectionLive(): SQL {
  return and(
    isNull(oauthGrant.revokedAt),
    or(isNull(oauthGrant.expiresAt), gt(oauthGrant.expiresAt, sql`now()`)),
    gt(oauthGrant.lastUsedAt, sql`now() - make_interval(days => ${CONNECTION_IDLE_DAYS})`),
  ) as SQL;
}
