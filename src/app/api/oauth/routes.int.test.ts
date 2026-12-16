/**
 * @file Integration tests for the OAuth routes (decision 0086): the token
 * and revocation endpoints take only a form, bounded in size, answer in JSON
 * nobody keeps and count the calls whose client, code or token doesn't hold
 * per IP address; the server's metadata is found only while the API is on.
 */
import { createHash, randomBytes } from 'node:crypto';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { addApp, approveApp } from '@/server/oauth';
import { RATE_LIMITS } from '@/server/rate-limit';

import {
  actorFor,
  createCompany,
  fillRateLimitBucket,
  memberActor,
  rateLimitHits,
  saveSettings,
  staffActor,
} from '../../../../tests/integration/helpers';
import { GET as getMetadata } from '../../.well-known/oauth-authorization-server/route';
import { ctx, db } from './_lib/test-helpers';
import { POST as revoke } from './revoke/route';
import { POST as token } from './token/route';

vi.mock('server-only', () => ({}));
// The test database in place of the app's.
vi.mock('@/server/app-context', async () => ({
  default: (await import('./_lib/test-helpers')).ctx,
}));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  /** Outside Next.js, there's no request to wait for. */
  connection: vi.fn(async () => {}),
}));

/** The redirect address the tests' apps register. */
const REDIRECT_URI = 'https://adiutor.test/oauth/callback';

/**
 * Registers a confidential app as a staff Admin.
 *
 * @returns The app's ID and its secret.
 */
async function registerApp(): Promise<{ id: string; secret: string }> {
  const admin = await staffActor(db, 'platform_admin');
  const { app, secret } = await addApp(ctx, admin, {
    name: 'Adiutor Tests Sync',
    kind: 'confidential',
    scopes: ['read'],
    redirectUris: [REDIRECT_URI],
  });
  return { id: app.id, secret: secret ?? '' };
}

/**
 * Allows an app as someone at a company who just signed in.
 *
 * @param appId - The app.
 * @returns The code and its verifier.
 */
async function allow(appId: string): Promise<{ code: string; verifier: string }> {
  const company = await createCompany(db);
  const client = await memberActor(db, company.id, 'client');
  const verifier = randomBytes(32).toString('base64url');
  const { url } = await approveApp(
    ctx,
    await actorFor(db, client.id, {}),
    {
      responseType: 'code',
      clientId: appId,
      redirectUri: REDIRECT_URI,
      scope: 'read',
      state: undefined,
      codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
      codeChallengeMethod: 'S256',
    },
    '90',
  );
  return { code: new URL(url).searchParams.get('code') ?? '', verifier };
}

/** The key the misses of calls from the tests' address count under. */
const MISS_KEY = 'oauth-miss:ip:unknown';

/**
 * A call to an OAuth endpoint with a form.
 *
 * @param path - The path.
 * @param form - The form's fields; a string is sent as it is.
 * @param headers - Headers in place of the defaults.
 * @returns The request.
 */
function post(
  path: string,
  form: Record<string, string> | string,
  headers: Record<string, string> = {},
): Request {
  return new Request(`https://adiutor.test${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: typeof form === 'string' ? form : new URLSearchParams(form).toString(),
  });
}

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

describe('POST /api/oauth/token', () => {
  it('exchanges a code in JSON nobody keeps', async () => {
    const app = await registerApp();
    const { code, verifier } = await allow(app.id);

    const response = await token(
      post('/api/oauth/token', {
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
        client_id: app.id,
        client_secret: app.secret,
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await response.json()).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
  });

  it('takes only a form, and only a small one', async () => {
    const json = await token(
      post('/api/oauth/token', '{}', { 'Content-Type': 'application/json' }),
    );
    expect(json.status).toBe(400);
    expect(await json.json()).toEqual({ error: 'invalid_request' });

    const large = await token(post('/api/oauth/token', `code=${'a'.repeat(9000)}`));
    expect(large.status).toBe(413);
  });

  it('counts calls whose client or code does not hold, per IP address', async () => {
    const app = await registerApp();

    const miss = await token(
      post('/api/oauth/token', {
        grant_type: 'authorization_code',
        code: 'not-a-code',
        redirect_uri: REDIRECT_URI,
        code_verifier: randomBytes(32).toString('base64url'),
        client_id: app.id,
        client_secret: app.secret,
      }),
    );

    expect((await miss.json()).error).toBe('invalid_grant');
    expect(await rateLimitHits(db, MISS_KEY)).toBe(1);
  });

  it('refuses calls from an address past its misses', async () => {
    const app = await registerApp();
    await fillRateLimitBucket(db, MISS_KEY, RATE_LIMITS.oauthTokenMissesPerIp.limit);

    const response = await token(
      post('/api/oauth/token', {
        grant_type: 'refresh_token',
        refresh_token: 'adr_wrong',
        client_id: app.id,
        client_secret: 'ads_wrong',
      }),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toMatch(/^\d+$/);
  });
});

describe('POST /api/oauth/revoke', () => {
  it('answers 200 for a token it does not know', async () => {
    const app = await registerApp();

    const response = await revoke(
      post('/api/oauth/revoke', {
        token: 'adr_unknown',
        client_id: app.id,
        client_secret: app.secret,
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({});
  });
});

describe('GET /.well-known/oauth-authorization-server', () => {
  it('describes the server while the API is on, and is not found while it is off', async () => {
    const response = await getMetadata();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      issuer: ctx.baseUrl.replace(/\/$/, ''),
      code_challenge_methods_supported: ['S256'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
    });

    await saveSettings(db, { 'api.enabled': false });
    expect((await getMetadata()).status).toBe(404);
  });
});
