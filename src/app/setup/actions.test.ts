/**
 * @file Tests for the action of the setup's first step: it signs the new
 * Admin in and goes on, and says so when someone else was first.
 */
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { auth } from '@/lib/auth';
import markActingAsChanged from '@/server/auth/acting-as-changed';
import { ServiceError } from '@/server/errors';
import { setUpPlatform } from '@/server/setup';

import form from '../../../tests/ui/form';
import setupAction from './actions';

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { signInEmail: vi.fn() } } }));
vi.mock('@/lib/i18n/request-locale', () => ({ default: vi.fn(async () => 'nl-NL') }));
vi.mock('@/server/app-context', () => ({ default: { db: 'db' } }));
vi.mock('@/server/auth/acting-as-changed', () => ({ default: vi.fn() }));
vi.mock('@/server/setup', () => ({ setUpPlatform: vi.fn() }));

/** The fields of the form, as the page sends it. */
const FIELDS = {
  name: 'Setup Admin',
  email: 'Setup@adiutor.test',
  password: 'setup-password-1',
  timeZone: 'Europe/Amsterdam',
};

beforeEach(() => {
  vi.mocked(redirect).mockClear();
  vi.mocked(auth.api.signInEmail).mockClear();
  vi.mocked(markActingAsChanged).mockClear();
  vi.mocked(setUpPlatform)
    .mockReset()
    .mockResolvedValue({ email: 'setup@adiutor.test' } as Awaited<
      ReturnType<typeof setUpPlatform>
    >);
});

describe('setupAction', () => {
  it('makes the account in the page’s language, signs in and goes on to the next step', async () => {
    await expect(setupAction(null, form(FIELDS))).rejects.toThrow('NEXT_REDIRECT');

    expect(setUpPlatform).toHaveBeenCalledWith(
      { db: 'db' },
      { ...FIELDS, defaultLocale: 'nl-NL', adminLocale: 'nl-NL' },
    );
    expect(auth.api.signInEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { email: 'setup@adiutor.test', password: FIELDS.password },
      }),
    );
    expect(markActingAsChanged).toHaveBeenCalledBefore(vi.mocked(redirect));
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/setup/security');
  });

  it('says that someone else was first, without signing anyone in', async () => {
    vi.mocked(setUpPlatform).mockRejectedValue(
      new ServiceError('conflict', 'errors.setup.alreadySetUp'),
    );

    expect(await setupAction(null, form(FIELDS))).toEqual({ ok: true, data: { taken: true } });
    expect(auth.api.signInEmail).not.toHaveBeenCalled();
  });

  it('gives any other refusal as it is', async () => {
    vi.mocked(setUpPlatform).mockRejectedValue(
      new ServiceError('conflict', 'errors.setup.accountDeactivated'),
    );

    expect(await setupAction(null, form(FIELDS))).toMatchObject({ ok: false });
  });
});
