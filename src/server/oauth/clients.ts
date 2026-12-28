/**
 * @file Who calls the token and revocation endpoints (decision 0086): a
 * registered app, by its client ID and, for a confidential one, its secret,
 * sent in an `Authorization: Basic` header (`client_secret_basic`) or in the
 * form (`client_secret_post`), never both (RFC 6749 §2.3). A public app
 * sends its client ID alone, and never a secret. A removed app is no client.
 */
import { and, eq, isNull } from 'drizzle-orm';

import { oauthApp } from '@/db/schema';
import type { ApiScope } from '@/lib/api-tokens';
import type { AppAudience, OAuthAppKind } from '@/lib/oauth';
import { idSchema } from '@/lib/validation';

import type { ServiceContext } from '../context';
import { hashOAuthSecret, looksLikeSecret, sameHash } from './secrets';

/** An app that proved who it is. */
export interface OAuthClient extends AppAudience {
  /** Its ID. */
  id: string;
  /** Its name, given to its access tokens. */
  name: string;
  /** Its kind. */
  kind: OAuthAppKind;
  /** What it may ask for. */
  scopes: ApiScope[];
  /** Its redirect addresses. */
  redirectUris: string[];
}

/** Why a call's client doesn't count. */
export type ClientRefusal =
  /** The call names its client twice, or in two ways. */
  | 'invalid_request'
  /** No such app, a wrong or missing secret, or a secret from a public app. */
  | 'invalid_client';

/** The longest `Authorization` header read. */
const MAX_HEADER_LENGTH = 1000;

/**
 * Reads a `Basic` header's client ID and secret, each form-encoded
 * (RFC 6749 §2.3.1).
 *
 * @param header - The `Authorization` header.
 * @returns The two, `null` without a `Basic` header, or `'malformed'`.
 */
function basicCredentials(
  header: string | null,
): { clientId: string; secret: string } | null | 'malformed' {
  if (header === null || !/^basic /i.test(header)) {
    return null;
  }
  if (header.length > MAX_HEADER_LENGTH) {
    return 'malformed';
  }
  const decoded = Buffer.from(header.slice(6).trim(), 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) {
    return 'malformed';
  }
  try {
    /**
     * Decodes a form-encoded part.
     *
     * @param part - The part.
     * @returns It, decoded.
     */
    const decode = (part: string) => decodeURIComponent(part.replaceAll('+', ' '));
    return { clientId: decode(decoded.slice(0, colon)), secret: decode(decoded.slice(colon + 1)) };
  } catch {
    return 'malformed';
  }
}

/**
 * The app as a client, without its secret's hash.
 *
 * @param app - The app's row.
 * @returns The client.
 */
function clientOf(app: OAuthClient & { secretHash: string | null }): OAuthClient {
  return {
    id: app.id,
    name: app.name,
    kind: app.kind,
    audience: app.audience,
    companyId: app.companyId,
    scopes: app.scopes,
    redirectUris: app.redirectUris,
  };
}

/**
 * Finds the app that calls, and checks its secret.
 *
 * @param ctx - Service context.
 * @param form - The call's form.
 * @param authorization - Its `Authorization` header.
 * @returns The app, or why it doesn't count, and whether it used `Basic` (whose refusal names it).
 */
export async function authenticateClient(
  ctx: ServiceContext,
  form: URLSearchParams,
  authorization: string | null,
): Promise<{ client: OAuthClient } | { refusal: ClientRefusal; basic: boolean }> {
  const basic = basicCredentials(authorization);
  if (basic === 'malformed') {
    return { refusal: 'invalid_client', basic: true };
  }
  const formId = form.getAll('client_id');
  const formSecret = form.getAll('client_secret');
  if (formId.length > 1 || formSecret.length > 1 || (basic && formSecret.length > 0)) {
    return { refusal: 'invalid_request', basic: basic !== null };
  }
  if (basic && formId.length === 1 && formId[0] !== basic.clientId) {
    return { refusal: 'invalid_request', basic: true };
  }
  const clientId = basic?.clientId ?? formId[0];
  const secret = basic?.secret ?? formSecret[0] ?? null;
  const id = idSchema.safeParse(clientId);
  const [app] = id.success
    ? await ctx.db
        .select({
          id: oauthApp.id,
          name: oauthApp.name,
          kind: oauthApp.kind,
          audience: oauthApp.audience,
          companyId: oauthApp.companyId,
          scopes: oauthApp.scopes,
          redirectUris: oauthApp.redirectUris,
          secretHash: oauthApp.secretHash,
        })
        .from(oauthApp)
        .where(and(eq(oauthApp.id, id.data), isNull(oauthApp.removedAt)))
    : [];
  const refused = { refusal: 'invalid_client' as const, basic: basic !== null };
  if (!app) {
    return refused;
  }
  if (app.kind === 'public') {
    // A public app keeps no secret: one sent means it isn't the app it says.
    return secret === null || secret === '' ? { client: clientOf(app) } : refused;
  }
  if (
    secret === null ||
    app.secretHash === null ||
    !looksLikeSecret(secret) ||
    !sameHash(hashOAuthSecret(secret), app.secretHash)
  ) {
    return refused;
  }
  return { client: clientOf(app) };
}
