/**
 * @file `POST /api/oauth/revoke` (decision 0086, RFC 7009): a registered
 * app ends a refresh token (and with it the connection) or an access token
 * it was given (`answerRevokeRequest`).
 */
import { answerRevokeRequest } from '@/server/oauth';

import oauthRoute from '../_lib/route';

/** Answers a call to the revocation endpoint. */
export const POST = oauthRoute(answerRevokeRequest);
