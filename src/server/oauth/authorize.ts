/**
 * @file The authorization endpoint of OAuth for registered apps (decision
 * 0086): what the consent page at `/oauth/authorize` checks of the app's
 * request, and what allowing or cancelling it does.
 *
 * An unknown or removed app, one that isn't for the person (decision 0106,
 * shown as an unknown one is, so nobody learns of it), a redirect address it didn't register, or the
 * API being off is shown on the page and never sent anywhere (RFC 6749
 * §4.1.2.1): Adiutor only sends people to an app's own addresses. Any other
 * fault goes back to the app as an `error`, with its `state` and the issuer
 * (`iss`, RFC 9207). Allowing is a lasting way in, like making an access
 * token: refused while signed in as someone, without a recent confirmation,
 * past the rate limit and past the most connections a person may have; it
 * makes the connection and a code, audited, and tells the person.
 */
import { and, count, eq, isNull, not } from 'drizzle-orm';

import { company, membership, oauthApp, oauthCode, oauthGrant, session, user } from '@/db/schema';
import type { ApiScope } from '@/lib/api-tokens';
import { mustSetUpMfa, needsFreshSignIn, needsRecentConfirmation } from '@/lib/authz/mfa';
import { firstRow } from '@/lib/defined';
import {
  type ConnectionLifetime,
  connectionEnd,
  isConnectionLifetime,
  MAX_CONNECTIONS_PER_USER,
  matchesAnyRedirectUri,
  OAUTH_CODE_SECONDS,
  parseScopeParam,
  scopesWithin,
} from '@/lib/oauth';
import { idSchema } from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import { readApiEnabled } from '../api';
import actorForApp from '../app-actor';
import { recordEvent } from '../audit';
import { queueSecurityNotice } from '../auth/security-notices';
import connectionLive from '../connection-live';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { neverExchanged } from './connections';
import { hashOAuthSecret, isCodeChallenge, newAuthorizationCode } from './secrets';

/** The longest `state` passed through: an app's own value, sent back as it is. */
const MAX_STATE_LENGTH = 500;

/** The parameters of an authorization request, as the page's address holds them. */
export interface AuthorizeParams {
  /** `response_type`: `code`. */
  responseType?: string | undefined;
  /** `client_id`: the app's ID. */
  clientId?: string | undefined;
  /** `redirect_uri`: one of the app's addresses. */
  redirectUri?: string | undefined;
  /** `scope`: what it asks for, separated by spaces. */
  scope?: string | undefined;
  /** `state`: the app's own value, sent back. */
  state?: string | undefined;
  /** `code_challenge`: the PKCE challenge. */
  codeChallenge?: string | undefined;
  /** `code_challenge_method`: `S256`. */
  codeChallengeMethod?: string | undefined;
}

/** A request the person may allow, checked. */
export interface AuthorizeRequest {
  /** The app. */
  app: {
    id: string;
    name: string;
    /** The company it belongs to, whose data alone it reaches, or `null` for the staff's. */
    company: { id: string; name: string } | null;
  };
  /** Where the person goes back to. */
  redirectUri: string;
  /** What the app asks for. */
  scopes: ApiScope[];
  /** The app's `state`, or `null`. */
  state: string | null;
  /** The PKCE challenge. */
  codeChallenge: string;
}

/** Why the page shows a fault instead of asking. */
export type AuthorizeRefusal =
  /** The app isn't registered (or was removed), or isn't for this person. */
  | 'app'
  /** The redirect address isn't one the app registered. */
  | 'redirect'
  /** The API is off, so no app may connect. */
  | 'off';

/** What the page does with a request. */
export type AuthorizeCheck =
  /** Asks the person. */
  | { kind: 'ask'; request: AuthorizeRequest }
  /** Shows a fault, sending nobody anywhere. */
  | { kind: 'refused'; reason: AuthorizeRefusal }
  /** Sends the person back to the app with an error. */
  | { kind: 'error'; url: string };

/** The OAuth errors sent back to an app's redirect address. */
type AuthorizeError =
  'invalid_request' | 'unsupported_response_type' | 'invalid_scope' | 'access_denied';

/**
 * Builds the address a person goes back to the app with.
 *
 * @param redirectUri - The app's address.
 * @param values - The parameters to add.
 * @returns The address.
 */
function backToApp(redirectUri: string, values: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(values)) {
    if (value !== null) {
      url.searchParams.set(name, value);
    }
  }
  return url.href;
}

/**
 * The address that tells an app of an error.
 *
 * @param ctx - Service context (the issuer is the app's address).
 * @param redirectUri - The app's address.
 * @param error - The error.
 * @param state - The app's `state`.
 * @returns The address.
 */
function errorUrl(
  ctx: Pick<ServiceContext, 'baseUrl'>,
  redirectUri: string,
  error: AuthorizeError,
  state: string | null,
): string {
  return backToApp(redirectUri, { error, state, iss: ctx.baseUrl });
}

/**
 * Checks an authorization request, as the consent page and its actions do.
 *
 * @param ctx - Service context.
 * @param actor - The person asked, whom the app must be for.
 * @param params - The request's parameters.
 * @returns Whether to ask the person, show a fault, or send them back with an error.
 */
export async function checkAuthorizeRequest(
  ctx: ServiceContext,
  actor: Actor,
  params: AuthorizeParams,
): Promise<AuthorizeCheck> {
  const clientId = idSchema.safeParse(params.clientId);
  const [app] = clientId.success
    ? await ctx.db
        .select({
          id: oauthApp.id,
          name: oauthApp.name,
          scopes: oauthApp.scopes,
          redirectUris: oauthApp.redirectUris,
          audience: oauthApp.audience,
          companyId: oauthApp.companyId,
          companyName: company.name,
        })
        .from(oauthApp)
        .leftJoin(company, eq(company.id, oauthApp.companyId))
        .where(and(eq(oauthApp.id, clientId.data), isNull(oauthApp.removedAt)))
    : [];
  if (!app || (await actorForApp(ctx.db, actor, app)).state !== 'ok') {
    return { kind: 'refused', reason: 'app' };
  }
  const redirectUri = params.redirectUri ?? '';
  if (!matchesAnyRedirectUri(app.redirectUris, redirectUri)) {
    return { kind: 'refused', reason: 'redirect' };
  }
  if (!(await readApiEnabled(ctx.db))) {
    return { kind: 'refused', reason: 'off' };
  }
  // From here on, a fault goes back to the app, which made the request.
  const rawState = params.state ?? null;
  const state = rawState !== null && rawState.length <= MAX_STATE_LENGTH ? rawState : null;
  if (rawState !== null && state === null) {
    return { kind: 'error', url: errorUrl(ctx, redirectUri, 'invalid_request', null) };
  }
  if (params.responseType !== 'code') {
    return { kind: 'error', url: errorUrl(ctx, redirectUri, 'unsupported_response_type', state) };
  }
  const codeChallenge = params.codeChallenge ?? '';
  if (params.codeChallengeMethod !== 'S256' || !isCodeChallenge(codeChallenge)) {
    return { kind: 'error', url: errorUrl(ctx, redirectUri, 'invalid_request', state) };
  }
  const scopes = parseScopeParam(params.scope);
  if (!scopes || !scopesWithin(scopes, app.scopes)) {
    return { kind: 'error', url: errorUrl(ctx, redirectUri, 'invalid_scope', state) };
  }
  return {
    kind: 'ask',
    request: {
      app: {
        id: app.id,
        name: app.name,
        company:
          app.companyId !== null && app.companyName !== null
            ? { id: app.companyId, name: app.companyName }
            : null,
      },
      redirectUri,
      scopes,
      state,
      codeChallenge,
    },
  };
}

/**
 * Checks a request again for an action: one the page wouldn't ask about is
 * refused, or sent back with its error.
 *
 * @param ctx - Service context.
 * @param actor - The person asked.
 * @param params - The request's parameters.
 * @returns The request, or the address that sends the person back with an error.
 * @throws {ServiceError} `invalid` (`errors.oauth.request`) for one the page shows a fault for.
 */
async function requestToAnswer(
  ctx: ServiceContext,
  actor: Actor,
  params: AuthorizeParams,
): Promise<AuthorizeRequest | { url: string }> {
  const check = await checkAuthorizeRequest(ctx, actor, params);
  if (check.kind === 'refused') {
    throw new ServiceError('invalid', 'errors.oauth.request');
  }
  return check.kind === 'error' ? { url: check.url } : check.request;
}

/**
 * Makes a connection and its code, in one transaction.
 *
 * @param ctx - Service context.
 * @param actor - The person allowing it.
 * @param request - The checked request.
 * @param lifetime - How long it lasts.
 * @param code - The code, whose hash is kept.
 * @returns The connection's ID and its audit event.
 * @throws {ServiceError} `invalid` past the most connections, or when the app was removed, lost a
 *   scope it's asked for or is no longer for the person meanwhile.
 */
async function connect(
  ctx: ServiceContext,
  actor: Actor,
  request: AuthorizeRequest,
  lifetime: ConnectionLifetime,
  code: string,
): Promise<{ connectionId: string; auditEventId: string }> {
  return ctx.db.transaction(async (tx) => {
    // The person's row is locked first, so approvals at once take turns and can't pass the cap,
    // and so does a change that takes them off the staff or out of the company (`setStaffRole`,
    // `changeMembership`): it ends this connection, or this one sees the change. Not `FOR
    // UPDATE`: a change to the app that ends the person's earlier connection holds the app's row
    // and needs a key lock on theirs for its audit event, which would deadlock with this one.
    const [person] = await tx
      .select({ platformRole: user.platformRole, deactivatedAt: user.deactivatedAt })
      .from(user)
      .where(eq(user.id, actor.id))
      .for('no key update');
    const roles = await tx
      .select({ companyId: membership.companyId, role: membership.role })
      .from(membership)
      .where(eq(membership.userId, actor.id));
    // The app is read again next, locked against a change: whoever removes it, narrows whom it's
    // for or takes a scope away at the same moment (`editApp`, `removeApp`) waits for this
    // connection, then ends it, or this one waits and sees the change.
    const [app] = await tx
      .select({
        scopes: oauthApp.scopes,
        audience: oauthApp.audience,
        companyId: oauthApp.companyId,
      })
      .from(oauthApp)
      .where(and(eq(oauthApp.id, request.app.id), isNull(oauthApp.removedAt)))
      .for('share');
    if (
      !person ||
      person.deactivatedAt !== null ||
      !app ||
      !scopesWithin(request.scopes, app.scopes)
    ) {
      throw new ServiceError('invalid', 'errors.oauth.request');
    }
    const now = new Date();
    const asNow = {
      ...actor,
      platformRole: person.platformRole ?? null,
      memberships: Object.fromEntries(roles.map(({ companyId, role }) => [companyId, role])),
    };
    if ((await actorForApp(tx, asNow, app)).state !== 'ok') {
      throw new ServiceError('invalid', 'errors.oauth.request');
    }
    const [{ live } = { live: 0 }] = await tx
      .select({ live: count() })
      .from(oauthGrant)
      .where(and(eq(oauthGrant.userId, actor.id), connectionLive(), not(neverExchanged())));
    if (live >= MAX_CONNECTIONS_PER_USER) {
      throw new ServiceError('invalid', 'errors.oauth.tooManyConnections', {
        count: MAX_CONNECTIONS_PER_USER,
      });
    }
    // How the session that allows it passed its second step, as for an access token: a later
    // promotion to a role that requires MFA ends the connection when that doesn't count.
    const sessionId = idSchema.safeParse(actor.sessionId);
    const [made] = sessionId.success
      ? await tx
          .select({ mfaVerified: session.mfaVerified, mfaMethod: session.mfaMethod })
          .from(session)
          .where(eq(session.id, sessionId.data))
      : [];
    const added = firstRow(
      await tx
        .insert(oauthGrant)
        .values({
          appId: request.app.id,
          userId: actor.id,
          scopes: request.scopes,
          expiresAt: connectionEnd(lifetime, now),
          mfaVerified: made?.mfaVerified ?? false,
          mfaMethod: made?.mfaVerified ? (made.mfaMethod ?? null) : null,
        })
        .returning({ id: oauthGrant.id, expiresAt: oauthGrant.expiresAt }),
      'the added connection',
    );
    await tx.insert(oauthCode).values({
      grantId: added.id,
      codeHash: hashOAuthSecret(code),
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      expiresAt: new Date(now.getTime() + OAUTH_CODE_SECONDS * 1000),
    });
    const eventId = await recordEvent(
      ctx,
      {
        action: 'oauth_grant_created',
        actorUserId: actor.id,
        targetUserId: actor.id,
        companyId: app.companyId,
        details: {
          connection: added.id,
          app: request.app.id,
          name: request.app.name,
          scopes: request.scopes,
          expiresAt: added.expiresAt?.toISOString() ?? null,
        },
      },
      tx,
    );
    return { connectionId: added.id, auditEventId: eventId };
  });
}

/**
 * Allows an app: makes the connection, for the lifetime the person chose,
 * and a code the app exchanges for its tokens.
 *
 * @param ctx - Service context.
 * @param actor - The person allowing it.
 * @param params - The request's parameters.
 * @param lifetime - How long the connection lasts (`CONNECTION_LIFETIMES`), as the form sends it.
 * @returns The address that takes the person back to the app, with the code.
 * @throws {ServiceError} `signed_in_as`; `forbidden` without MFA the role requires or a fresh
 *   enough sign-in; `confirmation_required`; `invalid` for a request the page refuses, a lifetime
 *   it doesn't offer and past the most connections; `rate_limited`.
 */
export async function approveApp(
  ctx: ServiceContext,
  actor: Actor,
  params: AuthorizeParams,
  lifetime: string,
): Promise<{ url: string }> {
  assertNotSignedInAs(actor);
  if (mustSetUpMfa(actor)) {
    throw new ServiceError('forbidden', 'errors.oauth.mfaRequired');
  }
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.oauth.confirmationRequired');
  }
  if (needsFreshSignIn(actor)) {
    throw new ServiceError('forbidden', 'errors.signIn.sessionNotFresh');
  }
  if (!isConnectionLifetime(lifetime)) {
    throw new ServiceError('invalid', 'errors.oauth.lifetime');
  }
  const request = await requestToAnswer(ctx, actor, params);
  if ('url' in request) {
    return request;
  }
  await assertRateLimit(ctx, `oauth-approvals:user:${actor.id}`, RATE_LIMITS.oauthApprovalsPerUser);
  const code = newAuthorizationCode();
  const { auditEventId } = await connect(ctx, actor, request, lifetime, code);
  await queueSecurityNotice(ctx.db, actor.id, 'app_connected', {
    auditEventId,
    appId: request.app.id,
  });
  return {
    url: backToApp(request.redirectUri, { code, state: request.state, iss: ctx.baseUrl }),
  };
}

/**
 * Cancels a request: the person goes back to the app, which is told they
 * didn't allow it.
 *
 * @param ctx - Service context.
 * @param actor - The person asked.
 * @param params - The request's parameters.
 * @returns The address that takes the person back to the app.
 * @throws {ServiceError} `invalid` (`errors.oauth.request`) for one the page shows a fault for.
 */
export async function denyApp(
  ctx: ServiceContext,
  actor: Actor,
  params: AuthorizeParams,
): Promise<{ url: string }> {
  const request = await requestToAnswer(ctx, actor, params);
  if ('url' in request) {
    return request;
  }
  return { url: errorUrl(ctx, request.redirectUri, 'access_denied', request.state) };
}
