/**
 * @file Tests for the health check: the status from the database, and which
 * build runs (a development build's commit, a release's version) only for a
 * staff Admin's session, or for everyone once the operator sets
 * `HEALTH_SHOWS_VERSION=true`; a session that can't be read never changes the
 * status.
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { env } from '@/lib/env';
import type { Actor } from '@/server/actor';
import { getOptionalActor } from '@/server/authz';
import { isHealthy } from '@/server/health';

import packageJson from '../../../../package.json';
import { GET } from './route';

vi.mock('next/server', () => ({ connection: vi.fn(async () => {}) }));
vi.mock('@/db', () => ({ db: 'the database' }));
vi.mock('@/lib/env', () => ({ env: {} }));
vi.mock('@/server/authz', () => ({ getOptionalActor: vi.fn() }));
vi.mock('@/server/health', () => ({ isHealthy: vi.fn() }));

/** What the answer says of a development build: the commit it compiled in, without the version. */
const DEVELOPMENT = { commit: 'd1af0a4' };

/** A staff Admin with MFA, whose session had its second step. */
const staffAdmin = {
  id: 'staff-admin-id',
  platformRole: 'platform_admin',
  signedInAs: null,
  canConfirmSessions: true,
  mfaEnabled: true,
  mfaRequired: true,
  sessionMfaVerified: true,
  fromRequestLink: false,
} as unknown as Actor;

/** Someone at a company, whose session counts. */
const companyUser = {
  id: 'company-user-id',
  platformRole: null,
  signedInAs: null,
  canConfirmSessions: false,
  mfaEnabled: false,
  mfaRequired: false,
  sessionMfaVerified: false,
  fromRequestLink: false,
} as unknown as Actor;

/**
 * Asks for the health check.
 *
 * @param get - The route's handler, when it's a fresh copy of the module.
 * @returns The answer's status, body and caching.
 */
async function check(get: typeof GET = GET) {
  const response = await get();
  return {
    status: response.status,
    body: (await response.json()) as unknown,
    cache: response.headers.get('cache-control'),
  };
}

beforeEach(() => {
  vi.mocked(isHealthy).mockReset().mockResolvedValue(true);
  vi.mocked(getOptionalActor).mockReset().mockResolvedValue(null);
  delete (env as { HEALTH_SHOWS_VERSION?: string }).HEALTH_SHOWS_VERSION;
  // As `next.config.ts` compiles it in (`src/build-globals.d.ts`).
  vi.stubGlobal('ADIUTOR_BUILD_COMMIT', 'd1af0a440f2de96aa49f1ce1dd8d6d8a7d0b499a');
});

afterEach(() => {
  vi.unstubAllGlobals();
  // Ends the `console.warn` spies with their test, so a later test's warning shows.
  vi.restoreAllMocks();
});

describe('GET /api/health', () => {
  it('says only that the app is healthy when signed out', async () => {
    expect(await check()).toEqual({ status: 200, body: { status: 'ok' }, cache: 'no-store' });
  });

  it('says it is unavailable when the database isn’t ready, without reading the session', async () => {
    vi.mocked(isHealthy).mockResolvedValue(false);
    expect(await check()).toEqual({
      status: 503,
      body: { status: 'unavailable' },
      cache: 'no-store',
    });
    expect(getOptionalActor).not.toHaveBeenCalled();
  });

  it('adds a development build’s commit for a staff Admin', async () => {
    vi.mocked(getOptionalActor).mockResolvedValue(staffAdmin);
    expect((await check()).body).toEqual({ status: 'ok', ...DEVELOPMENT });
  });

  it('adds a release’s version for a staff Admin', async () => {
    vi.stubGlobal('ADIUTOR_BUILD_COMMIT', '');
    vi.mocked(getOptionalActor).mockResolvedValue(staffAdmin);
    expect((await check()).body).toEqual({ status: 'ok', version: packageJson.version });
  });

  it('keeps the version from someone at a company', async () => {
    vi.mocked(getOptionalActor).mockResolvedValue(companyUser);
    expect((await check()).body).toEqual({ status: 'ok' });
  });

  it('keeps the version from a staff Admin who still has to confirm the session', async () => {
    vi.mocked(getOptionalActor).mockResolvedValue({ ...staffAdmin, sessionMfaVerified: false });
    expect((await check()).body).toEqual({ status: 'ok' });
  });

  it('stays healthy when the session can’t be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.mocked(getOptionalActor).mockRejectedValue(new Error('connection reset'));
    expect(await check()).toEqual({ status: 200, body: { status: 'ok' }, cache: 'no-store' });
  });

  it('stays healthy when the sign-in code can’t load', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.resetModules();
    vi.doMock('@/server/authz', () => {
      throw new Error('cannot load');
    });
    try {
      const health = await import('@/server/health');
      vi.mocked(health.isHealthy).mockResolvedValue(true);
      const route = await import('./route');
      expect(await check(route.GET)).toEqual({
        status: 200,
        body: { status: 'ok' },
        cache: 'no-store',
      });
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      // Puts the file's own mock back: `vi.doUnmock` would remove it too, as a module has one
      // mock, and every later test would load the real sign-in code.
      vi.doMock('@/server/authz', () => ({ getOptionalActor }));
    }
  });

  it('tells everyone which build runs once the operator turns it on, even when unavailable', async () => {
    Object.assign(env, { HEALTH_SHOWS_VERSION: 'true' });
    vi.mocked(isHealthy).mockResolvedValue(false);
    expect((await check()).body).toEqual({ status: 'unavailable', ...DEVELOPMENT });
    expect(getOptionalActor).not.toHaveBeenCalled();
  });

  it('keeps it to staff Admins when the operator turns it off', async () => {
    Object.assign(env, { HEALTH_SHOWS_VERSION: 'false' });
    expect((await check()).body).toEqual({ status: 'ok' });
  });
});
