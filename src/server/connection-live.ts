/**
 * @file When a connection is live (decision 0086): what an app's access and
 * refresh tokens need, which the API's call check, the OAuth module and the
 * account rules that end connections all share, and the company a connection's
 * app belongs to, which the audit events about it name.
 */
import { and, gt, isNull, or, type SQL, sql } from 'drizzle-orm';

import { oauthApp, oauthGrant } from '@/db/schema';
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

/**
 * The company a connection's app belongs to (decision 0106), or `null` for
 * one of the staff's, for the audit event of a connection that's ended.
 *
 * @returns The column, for what an update of `oauth_grant` returns.
 */
export function connectionCompany(): SQL<string | null> {
  return sql<string | null>`(
    select owner.company_id from ${oauthApp} as owner where owner.id = ${sql.identifier('oauth_grant')}.app_id
  )`;
}
