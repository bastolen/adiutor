/**
 * @file Tests for the action of a company's Data tab: a copy that's started
 * says so and refreshes the page; without a recent confirmation it goes to
 * the step-up page and back to the card; and a copy a colleague started
 * meanwhile refreshes the page, which shows it. The rules are in
 * `src/server/company-copy`.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { startCompanyCopy } from '@/server/company-copy';
import { ServiceError } from '@/server/errors';

import form from '../../../../../../tests/ui/form';
import makeCopyAction from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: vi.fn(),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/company-copy', () => ({ startCompanyCopy: vi.fn() }));

/** What the button sends. */
const FIELDS = { company: 'adiutor-tests' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(startCompanyCopy).mockReset();
  vi.mocked(redirect)
    .mockReset()
    .mockImplementation((url) => {
      throw new Error(`redirected to ${url}`);
    });
  vi.mocked(getActor).mockResolvedValue({ id: 'admin-1' } as Awaited<ReturnType<typeof getActor>>);
});

describe('makeCopyAction', () => {
  it('starts a copy of the company and refreshes the page', async () => {
    expect(await makeCopyAction(null, form(FIELDS))).toMatchObject({ ok: true });
    expect(vi.mocked(startCompanyCopy).mock.calls[0]?.[2]).toEqual({
      company: 'adiutor-tests',
      kind: 'company',
    });
    expect(refresh).toHaveBeenCalled();
  });

  it.each([
    ['staff', 'staff'],
    ['company', 'company'],
    ['everything', 'company'],
  ])('makes the copy the field "%s" asks for: %s', async (sent, kind) => {
    await makeCopyAction(null, form({ ...FIELDS, kind: sent }));
    expect(vi.mocked(startCompanyCopy).mock.calls[0]?.[2]).toEqual({
      company: 'adiutor-tests',
      kind,
    });
  });

  it('asks to confirm it’s them first, and comes back to the card', async () => {
    vi.mocked(startCompanyCopy).mockRejectedValue(
      new ServiceError('confirmation_required', 'errors.forbidden'),
    );
    await makeCopyAction(null, form(FIELDS)).catch(() => undefined);
    expect(redirect).toHaveBeenCalledWith(
      `/auth/verify?callbackURL=${encodeURIComponent('/companies/adiutor-tests/data#company-copies')}&for=change`,
    );
  });

  it('refreshes the page when a colleague started one first', async () => {
    vi.mocked(startCompanyCopy).mockRejectedValue(
      new ServiceError('conflict', 'errors.companyCopy.alreadyMaking'),
    );
    expect(await makeCopyAction(null, form(FIELDS))).toMatchObject({ ok: false });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
