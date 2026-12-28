/**
 * @file What the OAuth module's integration tests share (decision 0086): the
 * test database's context, a registered app, a PKCE pair, a person who may
 * allow an app, and the calls an app makes.
 */
import { createHash, randomBytes } from 'node:crypto';

import { and, asc, eq, sql } from 'drizzle-orm';

import { oauthApp, queuedJob } from '@/db/schema';

import {
  actorFor,
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { addApp, type AppView } from './apps';
import { approveApp, type AuthorizeParams } from './authorize';
import { answerTokenRequest, type OAuthAnswer } from './token';

/**
 * The test database context these tests share. Each test file imports this
 * module afresh (Vitest isolates test files), so each gets its own context.
 */
export const { ctx, db, sent } = setupTestContext();

/** The redirect address the tests' apps register. */
export const REDIRECT_URI = 'https://adiutor.test/oauth/callback';

/** A PKCE pair: a verifier and its S256 challenge. */
export interface Pkce {
  /** The verifier, sent with the code. */
  verifier: string;
  /** Its challenge, sent to the consent page. */
  challenge: string;
}

/**
 * Makes a PKCE pair, as an app would.
 *
 * @returns The pair.
 */
export function pkce(): Pkce {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/**
 * Registers an app as a staff Admin.
 *
 * @param kind - Its kind.
 * @param values - Fields instead of the defaults (`read` and `write`, {@link REDIRECT_URI}, for
 *   everyone).
 * @returns The app, its secret and the staff Admin who added it.
 */
export async function registerApp(
  kind: 'confidential' | 'public' = 'confidential',
  values: Partial<{
    name: string;
    scopes: string[];
    redirectUris: string[];
    audience: string;
  }> = {},
): Promise<{ app: AppView; secret: string | null; admin: Actor }> {
  const admin = await staffActor(db, 'platform_admin');
  const { app, secret } = await addApp(ctx, admin, {
    name: 'Adiutor Tests Sync',
    kind,
    scopes: ['read', 'write'],
    redirectUris: [REDIRECT_URI],
    ...values,
  });
  return { app, secret, admin };
}

/**
 * Makes an app one company's, or the staff's alone (decision 0106), in the
 * database: what it's for decides everything these tests look at.
 *
 * @param app - The app.
 * @param companyId - The company, or `null` for only the staff.
 */
export async function keepAppTo(app: Pick<AppView, 'id'>, companyId: string | null): Promise<void> {
  await db
    .update(oauthApp)
    .set({ audience: companyId === null ? 'staff' : 'company', companyId })
    .where(eq(oauthApp.id, app.id));
}

/**
 * Someone at a company who signed in a moment ago, without a second step:
 * they may allow an app without confirming.
 *
 * @returns The actor.
 */
export async function freshClient(): Promise<Actor> {
  const company = await createCompany(db);
  const client = await memberActor(db, company.id, 'client');
  return actorFor(db, client.id, {});
}

/**
 * An authorization request's parameters, as an app sends them.
 *
 * @param app - The app.
 * @param pair - The PKCE pair.
 * @param values - Parameters instead of the defaults.
 * @returns The parameters.
 */
export function authorizeParams(
  app: Pick<AppView, 'id'>,
  pair: Pkce,
  values: Partial<AuthorizeParams> = {},
): AuthorizeParams {
  return {
    responseType: 'code',
    clientId: app.id,
    redirectUri: REDIRECT_URI,
    scope: 'read',
    state: 'adiutor-tests-state',
    codeChallenge: pair.challenge,
    codeChallengeMethod: 'S256',
    ...values,
  };
}

/**
 * Allows an app as a person, and reads the code from where they're sent.
 *
 * @param actor - The person.
 * @param app - The app.
 * @param pair - The PKCE pair.
 * @param values - Parameters instead of the defaults, and the lifetime (90 days by default).
 * @returns The code, and the address they were sent to.
 */
export async function allow(
  actor: Actor,
  app: Pick<AppView, 'id'>,
  pair: Pkce,
  values: Partial<AuthorizeParams> & { lifetime?: string } = {},
): Promise<{ code: string; url: URL }> {
  const { lifetime = '90', ...params } = values;
  const { url } = await approveApp(ctx, actor, authorizeParams(app, pair, params), lifetime);
  const back = new URL(url);
  return { code: back.searchParams.get('code') ?? '', url: back };
}

/**
 * Calls the token endpoint as a confidential app (`client_secret_post`), or
 * a public one without a secret.
 *
 * @param app - The app.
 * @param secret - Its secret, or `null` for a public app.
 * @param values - The form's other fields.
 * @returns The answer.
 */
export function callToken(
  app: Pick<AppView, 'id'>,
  secret: string | null,
  values: Record<string, string>,
): Promise<OAuthAnswer> {
  const form = new URLSearchParams({
    client_id: app.id,
    ...(secret === null ? {} : { client_secret: secret }),
    ...values,
  });
  return answerTokenRequest(ctx, form, null);
}

/**
 * Exchanges a code for the first tokens.
 *
 * @param app - The app.
 * @param secret - Its secret, or `null` for a public app.
 * @param code - The code.
 * @param pair - The PKCE pair it was asked with.
 * @returns The answer.
 */
export function exchange(
  app: Pick<AppView, 'id'>,
  secret: string | null,
  code: string,
  pair: Pkce,
): Promise<OAuthAnswer> {
  return callToken(app, secret, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: pair.verifier,
  });
}

/**
 * Reads a successful answer's tokens.
 *
 * @param answer - The answer.
 * @returns Its access token and refresh token.
 */
export function tokensOf(answer: OAuthAnswer): { access: string; refresh: string } {
  return { access: String(answer.body.access_token), refresh: String(answer.body.refresh_token) };
}

/**
 * The security notices queued for a user.
 *
 * @param userId - The user.
 * @returns Each notice's kind and app, oldest first.
 */
export async function noticesFor(
  userId: string,
): Promise<{ kind: string; appId: string | null; staffUserId: string | null }[]> {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(
      and(eq(queuedJob.kind, 'security-notice'), sql`${queuedJob.payload}->>'userId' = ${userId}`),
    )
    .orderBy(asc(queuedJob.id));
  return rows.map(({ payload }) => {
    const notice = payload as { kind: string; appId?: string | null; staffUserId?: string | null };
    return {
      kind: notice.kind,
      appId: notice.appId ?? null,
      staffUserId: notice.staffUserId ?? null,
    };
  });
}
