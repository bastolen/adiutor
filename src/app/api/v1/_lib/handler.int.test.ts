/**
 * @file Integration tests for what every route of the API does first
 * (decision 0081): a call counts only with an access token in use, while the
 * API is on, for an owner who is active and has the MFA their role requires;
 * every other call gets the same 401, cookies never count, a token without
 * the scope gets a 403, calls past a limit (per token, per person, and per
 * IP address for calls without a token that counts) get a 429, and each
 * answer is JSON no browser keeps. `/me` and `/request-types` show what the
 * token acts as, and the OpenAPI description is found only while the API is
 * on.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiToken, user } from '@/db/schema';
import { meSchema, requestTypesSchema } from '@/server/api';
import { RATE_LIMITS } from '@/server/rate-limit';

import {
  createCompany,
  enableTwoFactor,
  fillRateLimitBucket,
  memberActor,
  rateLimitHits,
  saveSettings,
  staffActor,
} from '../../../../../tests/integration/helpers';
import { GET as getMe } from '../me/route';
import { GET as getOpenApi } from '../openapi.json/route';
import { GET as getRequestTypes } from '../request-types/route';
import { apiRoute, created, noContent } from './handler';
import { call, db, routeContext, tokenFor } from './test-helpers';

vi.mock('server-only', () => ({}));
// The test database in place of the app's.
vi.mock('@/server/app-context', async () => ({ default: (await import('./test-helpers')).ctx }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  /** Outside Next.js, there's no request to wait for. */
  connection: vi.fn(async () => {}),
}));

/** No route parameters. */
const NONE = routeContext({});

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

describe('apiRoute', () => {
  it('answers who the token acts as, in JSON nobody keeps, and notes its use', async () => {
    const found = await createCompany(db, { name: 'Adiutor Tests' });
    const client = await memberActor(db, found.id, 'client');
    const token = await tokenFor(client.id);

    const response = await getMe(call('/api/v1/me', token), NONE);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = meSchema.parse(await response.json());
    expect(body.data.user).toEqual({
      id: client.id,
      name: client.name,
      staffRole: null,
      companies: [{ id: found.id, name: 'Adiutor Tests', role: 'client' }],
    });
    expect(body.data.token.scopes).toEqual(['read']);
    expect(body.data.token.app).toBeNull();
    const [stored] = await db
      .select({ lastUsedAt: apiToken.lastUsedAt })
      .from(apiToken)
      .where(eq(apiToken.userId, client.id));
    expect(stored?.lastUsedAt).toBeInstanceOf(Date);
  });

  it('refuses every call that doesn’t count with the same 401', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const revoked = await tokenFor(client.id, { revokedAt: new Date() });
    const expired = await tokenFor(client.id, { expiresAt: new Date(Date.now() - 1000) });
    const deactivated = await memberActor(db, found.id, 'client');
    const ofDeactivated = await tokenFor(deactivated.id);
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, deactivated.id));
    // A staff Admin must have MFA: without it, their token is refused.
    const admin = await staffActor(db, 'platform_admin');
    const withoutMfa = await tokenFor(admin.id);
    const valid = await tokenFor(client.id);

    const calls = [
      call('/api/v1/me'),
      call('/api/v1/me', 'ad_unknown'),
      // Longer than any token, or without the prefix: refused before any lookup.
      call('/api/v1/me', `ad_${'x'.repeat(200)}`),
      call('/api/v1/me', valid.slice(3)),
      call('/api/v1/me', revoked),
      call('/api/v1/me', expired),
      call('/api/v1/me', ofDeactivated),
      call('/api/v1/me', withoutMfa),
      new Request('https://adiutor.test/api/v1/me', {
        headers: { Authorization: `Basic ${valid}` },
      }),
      new Request('https://adiutor.test/api/v1/me', {
        headers: { Cookie: 'better-auth.session_token=anything' },
      }),
    ];
    const answers = await Promise.all(calls.map((request) => getMe(request, NONE)));
    const bodies = await Promise.all(answers.map((answer) => answer.json()));
    answers.forEach((answer) => {
      expect(answer.status).toBe(401);
      expect(answer.headers.get('Content-Type')).toBe('application/problem+json');
      expect(answer.headers.get('WWW-Authenticate')).toBe('Bearer');
    });
    expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    expect(bodies[0]).toMatchObject({ status: 401, code: 'unauthorized' });

    await enableTwoFactor(db, admin.id);
    expect((await getMe(call('/api/v1/me', withoutMfa), NONE)).status).toBe(200);
    await saveSettings(db, { 'api.enabled': false });
    expect((await getMe(call('/api/v1/me', valid), NONE)).status).toBe(401);
  });

  it('refuses a token without the scope', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const writeOnly = await tokenFor(client.id, { scopes: ['write'] });

    const response = await getMe(call('/api/v1/me', writeOnly), NONE);

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'insufficient_scope' });
  });
});

describe('the rate limits', () => {
  it('refuses a token past its limit, and not the owner’s other tokens', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const first = await tokenFor(client.id);
    const second = await tokenFor(client.id);
    const [firstRow] = await db
      .select({ id: apiToken.id })
      .from(apiToken)
      .where(eq(apiToken.userId, client.id))
      .orderBy(apiToken.id)
      .limit(1);
    await fillRateLimitBucket(
      db,
      `api:token:${firstRow?.id ?? ''}`,
      RATE_LIMITS.apiCallsPerToken.limit,
    );

    const refused = await getMe(call('/api/v1/me', first), NONE);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({ code: 'rate_limited' });
    expect((await getMe(call('/api/v1/me', second), NONE)).status).toBe(200);
  });

  it('answers a change with what it made, where it is, in JSON nobody keeps', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const token = await tokenFor(client.id, { scopes: ['read', 'write'] });

    const made = await apiRoute('write', async () => created({ made: true }, '/api/v1/made'))(
      call('/api/v1/made', token),
      NONE,
    );

    expect(made.status).toBe(201);
    expect(made.headers.get('Location')).toBe('/api/v1/made');
    expect(made.headers.get('Cache-Control')).toBe('no-store');
    expect(await made.json()).toEqual({ made: true });
  });

  it('counts changes per token on top of its calls, and leaves its reading alone', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const token = await tokenFor(client.id, { scopes: ['read', 'write'] });
    const [stored] = await db
      .select({ id: apiToken.id })
      .from(apiToken)
      .where(eq(apiToken.userId, client.id));
    await fillRateLimitBucket(
      db,
      `api:write:${stored?.id ?? ''}`,
      RATE_LIMITS.apiWritesPerToken.limit,
    );

    const refused = await apiRoute('write', async () => created({ made: true }))(
      call('/api/v1/made', token),
      NONE,
    );

    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({
      code: 'rate_limited',
      detail: 'Too many changes with this access token. Wait a moment, then try again.',
    });
    expect((await getMe(call('/api/v1/me', token), NONE)).status).toBe(200);
  });

  it('answers nothing for a change that leaves nothing to show', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const token = await tokenFor(client.id, { scopes: ['read', 'write'] });

    const removed = await apiRoute('write', async () => noContent())(
      call('/api/v1/removed', token),
      NONE,
    );

    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe('');
  });

  it('refuses every token of an owner past their limit across their tokens', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const token = await tokenFor(client.id);
    await fillRateLimitBucket(db, `api:user:${client.id}`, RATE_LIMITS.apiCallsPerUser.limit);

    expect((await getMe(call('/api/v1/me', token), NONE)).status).toBe(429);
  });

  it('counts calls without a token that counts per IP address', async () => {
    await getMe(call('/api/v1/me', 'ad_unknown'), NONE);

    expect(await rateLimitHits(db, 'api-miss:ip:unknown')).toBe(1);
  });

  it('refuses calls without a token that counts past the limit per IP address', async () => {
    await fillRateLimitBucket(db, 'api-miss:ip:unknown', RATE_LIMITS.apiMissesPerIp.limit);
    const refused = await getMe(call('/api/v1/me'), NONE);

    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: 'rate_limited' });
  });
});

describe('GET /api/v1/openapi.json', () => {
  it('describes the API without a token, and is not found while the API is off', async () => {
    const on = await getOpenApi();
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ openapi: '3.1.0' });

    await saveSettings(db, { 'api.enabled': false });
    expect((await getOpenApi()).status).toBe(404);
  });
});

describe('GET /api/v1/request-types', () => {
  it('lists the types, with starting priorities for the staff only', async () => {
    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const support = await staffActor(db, 'support');

    const forClient = requestTypesSchema.parse(
      await (
        await getRequestTypes(call('/api/v1/request-types', await tokenFor(client.id)), NONE)
      ).json(),
    );
    const forStaff = requestTypesSchema.parse(
      await (
        await getRequestTypes(call('/api/v1/request-types', await tokenFor(support.id)), NONE)
      ).json(),
    );

    expect(forClient.data.length).toBeGreaterThan(0);
    expect(forClient.data.every((type) => type.startingPriority === undefined)).toBe(true);
    expect(forStaff.data.every((type) => type.startingPriority !== undefined)).toBe(true);
  });
});
