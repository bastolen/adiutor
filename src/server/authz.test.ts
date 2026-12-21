/**
 * @file Tests for where `getActor()` sends people before they get to a page:
 * to confirm their session first, then to set up the MFA their role requires,
 * then to the guided setup's basics while those are missing (decision 0097),
 * and whom each option lets through.
 */
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { auth } from '@/lib/auth';
import type { SetupGuide } from '@/lib/setup';

import { type Actor, loadActor } from './actor';
import { type ActorOptions, getActor } from './authz';
import { readSetupGuide } from './setup';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  /**
   * Stops the caller, as the real one does, saying where to.
   *
   * @param path - Where it sends to.
   */
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect ${path}`);
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: vi.fn() } } }));
vi.mock('./app-context', () => ({ default: { db: {} } }));
vi.mock('./actor', () => ({ loadActor: vi.fn(), touchLastActive: vi.fn() }));
vi.mock('./auth/impersonation', () => ({
  actorSignedInAs: vi.fn(async (_db, _actor, signedInAs) => ({ actor: signedInAs })),
  endImpersonation: vi.fn(),
  findSessionImpersonation: vi.fn(async () => null),
}));
vi.mock('./background', () => ({ default: vi.fn() }));
vi.mock('./setup', () => ({ readSetupGuide: vi.fn() }));

/** A guided setup whose basics are left, and one whose basics are done. */
const BASICS_LEFT: SetupGuide = { steps: {}, finishedAt: null };
const BASICS_DONE: SetupGuide = { steps: { basics: 'done' }, finishedAt: null };

/** A staff Admin with their MFA, in a session that was confirmed with it. */
const ADMIN = {
  id: 'admin',
  platformRole: 'platform_admin',
  memberships: {},
  mfaRole: 'platform_admin',
  mfaRequired: true,
  mfaEnabled: true,
  canConfirmSessions: true,
  sessionMfaVerified: true,
  signedInAs: null,
} as unknown as Actor;

/** The same Admin just after making their account. */
const NEW_ADMIN: Actor = {
  ...ADMIN,
  mfaEnabled: false,
  canConfirmSessions: false,
  sessionMfaVerified: false,
};

/** The same Admin signing in again, before their second step. */
const UNCONFIRMED: Actor = { ...ADMIN, sessionMfaVerified: false };

/**
 * Where a visit ends.
 *
 * @param actor - Who visits.
 * @param guide - How far the guided setup is.
 * @param options - What the page passes.
 * @returns Where it's sent, or `the page`.
 */
async function visit(actor: Actor, guide: SetupGuide | null, options?: ActorOptions) {
  vi.mocked(loadActor).mockResolvedValue(actor);
  vi.mocked(readSetupGuide).mockResolvedValue(guide);
  try {
    await getActor(options);
    return 'the page';
  } catch (error) {
    return error instanceof Error ? error.message.replace('redirect ', '') : error;
  }
}

beforeEach(() => {
  vi.mocked(redirect).mockClear();
  vi.mocked(readSetupGuide).mockReset();
  vi.mocked(headers).mockResolvedValue(new Headers());
  vi.mocked(auth.api.getSession).mockResolvedValue({
    session: { id: 'session', createdAt: new Date() },
    user: { id: 'admin' },
  } as unknown as Awaited<ReturnType<typeof auth.api.getSession>>);
});

describe('getActor', () => {
  it('asks to confirm the session before anything else, whatever the page allows', async () => {
    const verify = '/auth/verify?callbackURL=%2Fdashboard';
    expect(await visit(UNCONFIRMED, BASICS_LEFT)).toBe(verify);
    expect(await visit(UNCONFIRMED, BASICS_LEFT, { allowMissingMfa: true })).toBe(verify);
    expect(await visit(UNCONFIRMED, BASICS_LEFT, { allowMissingBasics: true })).toBe(verify);
  });

  it('sends a new Admin to the setup’s two-step verification while the basics are missing', async () => {
    expect(await visit(NEW_ADMIN, BASICS_LEFT)).toBe('/setup/security');
    // The Basics step comes after it.
    expect(await visit(NEW_ADMIN, BASICS_LEFT, { allowMissingBasics: true })).toBe(
      '/setup/security',
    );
    expect(await visit(NEW_ADMIN, BASICS_LEFT, { allowMissingMfa: true })).toBe('the page');
  });

  it('sends an Admin without MFA to the Security page once the basics are done, or without a guided setup', async () => {
    expect(await visit(NEW_ADMIN, BASICS_DONE)).toBe('/account/security?setup=required');
    expect(await visit(NEW_ADMIN, null)).toBe('/account/security?setup=required');
  });

  it('sends an Admin with their MFA to the basics while those are missing', async () => {
    expect(await visit(ADMIN, BASICS_LEFT)).toBe('/setup/basics');
    expect(await visit(ADMIN, BASICS_LEFT, { allowMissingBasics: true })).toBe('the page');
    expect(await visit(ADMIN, BASICS_DONE)).toBe('the page');
    expect(await visit(ADMIN, null)).toBe('the page');
  });

  it('never sends anyone who can’t fill them in to the setup, nor reads the guide for them', async () => {
    const manager: Actor = { ...ADMIN, platformRole: 'manager', mfaRole: 'manager' };
    const companyUser: Actor = {
      ...ADMIN,
      platformRole: null,
      mfaRole: null,
      mfaRequired: false,
    };
    expect(await visit(manager, BASICS_LEFT)).toBe('the page');
    expect(await visit(companyUser, BASICS_LEFT)).toBe('the page');
    expect(
      await visit({ ...manager, mfaEnabled: false, canConfirmSessions: false }, BASICS_LEFT),
    ).toBe('/account/security?setup=required');
    expect(readSetupGuide).not.toHaveBeenCalled();
  });
});
