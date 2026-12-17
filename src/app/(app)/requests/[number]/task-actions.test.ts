/**
 * @file Tests for the actions of a request's Tasks card: each sends the
 * form's fields to its service, refreshes the page and confirms in words
 * naming the task as the service read it; a refusal says why and refreshes
 * nothing. The service's own rules are in `src/server/request-tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { linkTaskToRequest, unlinkRequestAndTask } from '@/server/request-tasks';

import form from '../../../../../tests/ui/form';
import { linkTaskToRequestAction, unlinkTaskFromRequestAction } from './task-actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/request-tasks', () => ({
  linkTaskToRequest: vi.fn(),
  unlinkRequestAndTask: vi.fn(),
}));

/** A staff member who works on requests and on the project. */
const staff = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The app context the actions pass on. */
const CONTEXT = { name: 'app context' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(getActor).mockResolvedValue(staff);
  vi.mocked(linkTaskToRequest).mockReset();
  vi.mocked(unlinkRequestAndTask).mockReset();
});

describe('linkTaskToRequestAction', () => {
  it('links the task typed, and names it', async () => {
    vi.mocked(linkTaskToRequest).mockResolvedValue({ changed: true, task: 'WR-12' });

    expect(await linkTaskToRequestAction(null, form({ request: '142', task: 'wr-12' }))).toEqual({
      ok: true,
      message: 'WR-12 linked.',
    });
    expect(linkTaskToRequest).toHaveBeenCalledWith(CONTEXT, staff, {
      request: '142',
      task: 'wr-12',
    });
    expect(refresh).toHaveBeenCalledOnce();

    vi.mocked(linkTaskToRequest).mockResolvedValue({ changed: false, task: 'WR-12' });
    expect(await linkTaskToRequestAction(null, form({ request: '142', task: 'WR-12' }))).toEqual({
      ok: true,
      message: 'WR-12 is linked to this request already.',
    });
  });

  it('says why a task can’t be linked', async () => {
    vi.mocked(linkTaskToRequest).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.requests.unknownTask'),
    );

    expect(await linkTaskToRequestAction(null, form({ request: '142', task: 'XY-1' }))).toEqual({
      ok: false,
      message: expect.any(String),
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('unlinkTaskFromRequestAction', () => {
  it('removes the link, and names the task', async () => {
    vi.mocked(unlinkRequestAndTask).mockResolvedValue({
      changed: true,
      request: 'AD-142',
      task: 'WR-12',
    });

    expect(
      await unlinkTaskFromRequestAction(null, form({ request: '142', task: 'WR-12' })),
    ).toEqual({ ok: true, message: 'Link to WR-12 removed.' });
    expect(unlinkRequestAndTask).toHaveBeenCalledWith(CONTEXT, staff, {
      request: '142',
      task: 'WR-12',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});
