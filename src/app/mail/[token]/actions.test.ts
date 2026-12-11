/**
 * @file Tests for the button on a held mail's page: it raises the mail
 * through the link in the chosen company, then refreshes and shows the
 * link's page again; a refusal (no company chosen, too many tries) stays on
 * the page with its message.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ServiceError } from '@/server/errors';
import { confirmHeldMail } from '@/server/incoming-mail';

import form from '../../../../tests/ui/form';
import { confirmHeldMailAction } from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/incoming-mail', () => ({ confirmHeldMail: vi.fn() }));

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(redirect).mockClear();
  vi.mocked(confirmHeldMail).mockReset();
});

describe('confirmHeldMailAction', () => {
  it('raises the mail in the chosen company, then refreshes and shows the link’s page', async () => {
    vi.mocked(confirmHeldMail).mockResolvedValue({
      state: 'used',
      kind: 'request',
      target: { number: 142, reference: 'AD-142' },
      leftOut: null,
    });

    await expect(
      confirmHeldMailAction(null, form({ token: 'link-token', company: 'company-id' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(confirmHeldMail).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, 'link-token', {
      company: 'company-id',
    });
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/mail/link-token');
    expect(refresh).toHaveBeenCalledBefore(vi.mocked(redirect));
  });

  it('sends no company when the page offered no choice', async () => {
    vi.mocked(confirmHeldMail).mockResolvedValue({
      state: 'expired',
      kind: 'request',
      target: null,
    });

    await expect(confirmHeldMailAction(null, form({ token: 'link-token' }))).rejects.toThrow(
      'NEXT_REDIRECT',
    );

    expect(confirmHeldMail).toHaveBeenCalledExactlyOnceWith({ name: 'app context' }, 'link-token', {
      company: null,
    });
  });

  it('stays on the page with the reason when no company was chosen', async () => {
    vi.mocked(confirmHeldMail).mockRejectedValue(
      new ServiceError('invalid', 'errors.heldMail.companyRequired'),
    );

    expect(await confirmHeldMailAction(null, form({ token: 'link-token', company: '' }))).toEqual({
      ok: false,
      message: 'Choose the company to raise the request in.',
    });

    expect(redirect).not.toHaveBeenCalled();
  });

  it('stays on the page with the reason when something changed since it was read', async () => {
    vi.mocked(confirmHeldMail).mockRejectedValue(
      new ServiceError('conflict', 'errors.heldMail.changed'),
    );

    expect(await confirmHeldMailAction(null, form({ token: 'link-token', company: 'c' }))).toEqual({
      ok: false,
      message:
        'Something changed since this page was opened, so nothing was done. Check the mail and press the button again.',
    });

    expect(redirect).not.toHaveBeenCalled();
  });

  it('stays on the page with the reason when there were too many tries', async () => {
    vi.mocked(confirmHeldMail).mockRejectedValue(
      new ServiceError('rate_limited', 'errors.tooManyAttempts', { minutes: 3 }),
    );

    expect(await confirmHeldMailAction(null, form({ token: 'link-token' }))).toEqual({
      ok: false,
      message: 'Too many attempts. Try again in 3 minutes.',
    });

    expect(redirect).not.toHaveBeenCalled();
  });
});
