/**
 * @file Tests for going on from a setup step that can be skipped: where it
 * goes, and what it refuses.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { passSetupStep } from '@/server/setup';

import passStepAction from './actions';

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  /**
   * Throws the address, as Next's own redirect ends the action.
   *
   * @param href - The address.
   */
  redirect: (href: string) => {
    throw new Error(`redirected to ${href}`);
  },
}));
vi.mock('@/lib/i18n/request-locale', () => ({ default: vi.fn(async () => 'en-US') }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/setup', () => ({ passSetupStep: vi.fn() }));

/** The Admin. */
const admin = { id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>;

/**
 * The form as a step's page sends it.
 *
 * @param step - The step it names.
 * @param choice - What the pressed button says.
 * @returns The form data.
 */
function stepForm(step: string, choice = 'skipped'): FormData {
  const data = new FormData();
  data.set('step', step);
  data.set('choice', choice);
  return data;
}

beforeEach(() => {
  vi.mocked(getActor).mockResolvedValue(admin);
  vi.mocked(passSetupStep).mockReset().mockResolvedValue('skipped');
  vi.mocked(refresh).mockReset();
});

describe('passStepAction', () => {
  it.each(['done', 'skipped'])(
    'stores the step as %s, refreshes, and goes to the next one',
    async (choice) => {
      await expect(passStepAction(null, stepForm('branding', choice))).rejects.toThrow(
        'redirected to /setup/requests',
      );

      expect(passSetupStep).toHaveBeenCalledExactlyOnceWith(
        { name: 'app context' },
        admin,
        'branding',
        choice,
      );
      expect(refresh).toHaveBeenCalledOnce();
    },
  );

  it('goes to the server check after the last step that can be skipped', async () => {
    await expect(passStepAction(null, stepForm('people'))).rejects.toThrow(
      'redirected to /setup/checks',
    );
  });

  it.each(['basics', 'security', 'constructor', ''])('refuses %j', async (step) => {
    expect(await passStepAction(null, stepForm(step))).toMatchObject({ ok: false });
    expect(passSetupStep).not.toHaveBeenCalled();
  });

  it.each(['left', ''])('refuses to leave a step as %j', async (choice) => {
    expect(await passStepAction(null, stepForm('email', choice))).toMatchObject({ ok: false });
    expect(passSetupStep).not.toHaveBeenCalled();
  });

  it('says why it was refused, and stays', async () => {
    vi.mocked(passSetupStep).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await passStepAction(null, stepForm('email'))).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
