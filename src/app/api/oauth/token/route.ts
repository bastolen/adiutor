/**
 * @file `POST /api/oauth/token` (decision 0086, RFC 6749 §3.2): a
 * registered app exchanges an authorization code, or a refresh token, for an
 * access token to the API and a new refresh token (`answerTokenRequest`).
 */
import { answerTokenRequest } from '@/server/oauth';

import oauthRoute from '../_lib/route';

/** Answers a call to the token endpoint. */
export const POST = oauthRoute(answerTokenRequest);
