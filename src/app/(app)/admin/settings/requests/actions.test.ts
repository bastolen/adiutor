/**
 * @file Tests for the server actions of the Requests tab of Settings that
 * aren't covered by their forms' tests: choosing the type of requests raised
 * by email.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { setEmailRequestType } from '@/server/requests';

import form from '../../../../../../tests/ui/form';
import { saveEmailRequestTypeAction } from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getTranslations: vi.fn(async () => (key: string) => (key === 'saved' ? 'Type saved.' : key)),
}));
// The other actions' services aren't used here, and some need the environment to load.
vi.mock('@/server/hours', () => ({}));
vi.mock('@/server/people/staff', () => ({}));
vi.mock('@/server/slas', () => ({}));
vi.mock('@/server/requests', () => ({ setEmailRequestType: vi.fn() }));

/** The staff Admin. */
const admin = { id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>;

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(setEmailRequestType).mockReset();
  vi.mocked(getActor).mockResolvedValue(admin);
});

describe('saveEmailRequestTypeAction', () => {
  it('saves the type that was sent, refreshes and says so', async () => {
    vi.mocked(setEmailRequestType).mockResolvedValue('bug');

    const result = await saveEmailRequestTypeAction(null, form({ type: 'bug' }));

    expect(setEmailRequestType).toHaveBeenCalledExactlyOnceWith(
      { name: 'app context' },
      admin,
      'bug',
    );
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, message: 'Type saved.' });
  });

  it('gives the reason a type was refused, without refreshing', async () => {
    vi.mocked(setEmailRequestType).mockRejectedValue(
      new ServiceError('invalid', 'errors.requestTypes.unavailable'),
    );

    const result = await saveEmailRequestTypeAction(null, form({ type: 'old' }));

    expect(result.ok).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
  });
});
