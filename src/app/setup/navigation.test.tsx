/**
 * @file Tests for who gets the setup's list of steps: anyone on a fresh
 * install, then only a staff Admin whose session counts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Actor } from '@/server/actor';
import { getOptionalActor } from '@/server/authz';
import { isWebSetupOpen, readSetupGuide } from '@/server/setup';

import Navigation from './navigation';

vi.mock('@/server/app-context', () => ({ default: { db: 'db' } }));
vi.mock('@/server/authz', async () => ({
  getOptionalActor: vi.fn(),
  // The real permissions of the session's staff role.
  getGlobalPermissions: (await import('@/lib/authz/permissions')).getGlobalPermissions,
}));
vi.mock('@/server/build-info', () => ({
  buildInfoFor: vi.fn(() => null),
}));
vi.mock('@/server/setup', () => ({
  isWebSetupOpen: vi.fn(),
  readSetupGuide: vi.fn(),
  setupProgressOf: vi.fn(() => ({ accountMade: true, secured: true, guide: null })),
}));

/** A staff Admin whose session was confirmed with their second step. */
const ADMIN = {
  platformRole: 'platform_admin',
  mfaRequired: true,
  mfaEnabled: true,
  canConfirmSessions: true,
  sessionMfaVerified: true,
  signedInAs: null,
} as unknown as Actor;

beforeEach(() => {
  vi.mocked(isWebSetupOpen).mockResolvedValue(false);
  vi.mocked(readSetupGuide).mockClear();
});

describe('Navigation', () => {
  it('shows the steps to anyone on a fresh install, and to the Admin after that', async () => {
    vi.mocked(getOptionalActor).mockResolvedValue(ADMIN);
    expect(await Navigation()).not.toBeNull();

    vi.mocked(getOptionalActor).mockResolvedValue(null);
    vi.mocked(isWebSetupOpen).mockResolvedValue(true);
    expect(await Navigation()).not.toBeNull();
  });

  it.each<[string, Actor | null]>([
    ['a stranger', null],
    ['someone else on the staff', { ...ADMIN, platformRole: 'manager' }],
    ['an Admin who still has to confirm', { ...ADMIN, sessionMfaVerified: false }],
  ])('shows %s nothing once there’s an account', async (_, actor) => {
    vi.mocked(getOptionalActor).mockResolvedValue(actor);

    expect(await Navigation()).toBeNull();
    expect(readSetupGuide).not.toHaveBeenCalled();
  });
});
