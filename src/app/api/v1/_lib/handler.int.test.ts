/**
 * @file Integration tests for what every route of the API does first
 * (decision 0081): a call counts only with an access token in use, while the
 * API is on, for an owner who is active and has the MFA their role requires;
 * every other call gets the same 401, cookies never count, a token without
 * the scope gets a 403, and each answer is JSON no browser keeps. `/me` and
 * `/request-types` show what the token acts as.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiToken, user } from '@/db/schema';
import { meSchema, requestTypesSchema } from '@/server/api';

import {
  createCompany,
  enableTwoFactor,
  memberActor,
  saveSettings,
  staffActor,
} from '../../../../../tests/integration/helpers';
import { GET as getMe } from '../me/route';
import { GET as getRequestTypes } from '../request-types/route';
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
