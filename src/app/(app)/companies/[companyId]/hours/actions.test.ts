/**
 * @file Tests for the actions of a company's Hours tab: a bundle changed by a
 * colleague meanwhile refreshes the page and tells the open dialog to close
 * (the dialog keeps the version it opened with), and any other refusal
 * refreshes nothing. The services' own rules are in `src/server/hours`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { changeBundle } from '@/server/hours';

import form from '../../../../../../tests/ui/form';
import { changeBundleAction } from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/hours', () => ({
  addBundle: vi.fn(),
  changeBundle: vi.fn(),
  removeBundle: vi.fn(),
}));

/** The fields of a bundle change, as the dialog sends them. */
const FIELDS = { company: 'company-1', bundle: 'bundle-1', version: '3', hours: '10' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(changeBundle).mockReset();
  vi.mocked(getActor).mockResolvedValue({ id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>);
});

describe('changeBundleAction', () => {
  it('refreshes the page and tells the dialog to close when a colleague changed the bundle first', async () => {
    vi.mocked(changeBundle).mockRejectedValue(
      new ServiceError('conflict', 'errors.hours.bundleChanged'),
    );

    expect(await changeBundleAction(null, form(FIELDS))).toEqual({
      ok: false,
      message:
        'Someone changed or removed this bundle in the meantime. Close this dialog to see it, then try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes nothing when the service refuses for another reason', async () => {
    vi.mocked(changeBundle).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await changeBundleAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
