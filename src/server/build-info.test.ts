/**
 * @file Tests for which build runs and who may see it: a development build
 * by the short commit it compiled in, a release by the version in
 * `package.json`, never both; for staff Admins whose session counts, and for
 * nobody else.
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import packageJson from '../../package.json';
import type { Actor } from './actor';
import { buildInfo, buildInfoFor, maySeeBuildInfo } from './build-info';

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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildInfo', () => {
  it('names a development build by its short commit alone', () => {
    vi.stubGlobal('ADIUTOR_BUILD_COMMIT', 'd1af0a440f2de96aa49f1ce1dd8d6d8a7d0b499a');
    expect(buildInfo()).toEqual({ commit: 'd1af0a4' });
  });

  it('names a release, built without a commit, by its version alone', () => {
    vi.stubGlobal('ADIUTOR_BUILD_COMMIT', '');
    expect(buildInfo()).toEqual({ version: packageJson.version });
  });

  it('names it by its version outside a Next.js build', () => {
    expect(buildInfo()).toEqual({ version: packageJson.version });
  });
});

describe('maySeeBuildInfo', () => {
  it('lets a staff Admin see it', () => {
    expect(maySeeBuildInfo(staffAdmin)).toBe(true);
  });

  it.each(['manager', 'finance', 'support', null])('keeps it from staff role %s', (role) => {
    expect(maySeeBuildInfo({ ...staffAdmin, platformRole: role } as Actor)).toBe(false);
  });

  it('keeps it from a staff Admin who still has to confirm the session', () => {
    expect(maySeeBuildInfo({ ...staffAdmin, sessionMfaVerified: false })).toBe(false);
  });

  it('keeps it from a staff Admin who still has to set up MFA', () => {
    expect(maySeeBuildInfo({ ...staffAdmin, mfaEnabled: false, canConfirmSessions: false })).toBe(
      false,
    );
  });
});

describe('buildInfoFor', () => {
  it('gives it to a staff Admin', () => {
    expect(buildInfoFor(staffAdmin)).toEqual(buildInfo());
  });

  it('gives nothing when signed out', () => {
    expect(buildInfoFor(null)).toBeNull();
  });
});
