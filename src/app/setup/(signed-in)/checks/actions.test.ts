/**
 * @file Tests for the server actions of the setup's last step.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor, requireGlobalPermission } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { finishSetup } from '@/server/setup';
import { sendTestEmail } from '@/server/smtp';

import { checkAgainAction, finishSetupAction, sendTestEmailAction } from './actions';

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
vi.mock('@/server/authz', () => ({ getActor: vi.fn(), requireGlobalPermission: vi.fn() }));
vi.mock('@/server/setup', () => ({ finishSetup: vi.fn() }));
vi.mock('@/server/smtp', () => ({ sendTestEmail: vi.fn() }));

/** The Admin. */
const admin = { id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>;

beforeEach(() => {
  vi.mocked(getActor).mockResolvedValue(admin);
  vi.mocked(requireGlobalPermission).mockResolvedValue(admin);
  vi.mocked(finishSetup).mockReset().mockResolvedValue();
  vi.mocked(sendTestEmail).mockReset().mockResolvedValue({ to: 'jane@adiutor.test' });
  vi.mocked(refresh).mockReset();
});

it('checks again by refreshing the page', async () => {
  expect(await checkAgainAction()).toEqual({ ok: true, message: 'The server was checked again.' });
  expect(refresh).toHaveBeenCalledOnce();
});

describe('sendTestEmailAction', () => {
  it('says where the email went', async () => {
    expect(await sendTestEmailAction()).toEqual({
      ok: true,
      message: 'Test email sent to jane@adiutor.test.',
    });
    expect(sendTestEmail).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, admin);
  });

  it('says why it failed', async () => {
    vi.mocked(sendTestEmail).mockRejectedValue(
      new ServiceError('invalid', 'errors.email.check.unreachable'),
    );
    expect(await sendTestEmailAction()).toEqual({
      ok: false,
      message: "The mail server couldn't be reached. Check its name and port.",
    });
  });
});

describe('finishSetupAction', () => {
  it('finishes, refreshes, and goes to the last page', async () => {
    await expect(finishSetupAction()).rejects.toThrow('redirected to /setup/done');
    expect(finishSetup).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, admin);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('stays when it is refused', async () => {
    vi.mocked(finishSetup).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));
    expect(await finishSetupAction()).toMatchObject({ ok: false });
    expect(refresh).not.toHaveBeenCalled();
  });
});
