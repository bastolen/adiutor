/**
 * @file Tests for the actions of a task's Linked tasks and Requests cards:
 * each sends the form's fields to its service, refreshes the page and
 * confirms in words naming the other task or the request; a refusal says
 * why and refreshes nothing. The services' own rules are in
 * `src/server/tasks` and `src/server/request-tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { linkRequestToTask, unlinkRequestAndTask } from '@/server/request-tasks';
import { linkTask, unlinkTask } from '@/server/tasks';

import form from '../../../../../tests/ui/form';
import {
  linkRequestAction,
  linkTaskAction,
  unlinkRequestAction,
  unlinkTaskAction,
} from './link-actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({ linkTask: vi.fn(), unlinkTask: vi.fn() }));
vi.mock('@/server/request-tasks', () => ({
  linkRequestToTask: vi.fn(),
  unlinkRequestAndTask: vi.fn(),
}));

/** Someone who works on the project. */
const worker = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The app context the actions pass on. */
const CONTEXT = { name: 'app context' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(getActor).mockResolvedValue(worker);
  vi.mocked(linkTask).mockReset();
  vi.mocked(unlinkTask).mockReset();
  vi.mocked(linkRequestToTask).mockReset();
  vi.mocked(unlinkRequestAndTask).mockReset();
});

describe('linkTaskAction', () => {
  it('links the task typed the way chosen, and names it', async () => {
    vi.mocked(linkTask).mockResolvedValue({ changed: true, other: 'WR-5' });

    expect(
      await linkTaskAction(null, form({ task: 'WR-12', other: '#5', kind: 'blocks' })),
    ).toEqual({ ok: true, message: 'WR-5 linked.' });
    expect(linkTask).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      other: '#5',
      kind: 'blocks',
    });
    expect(refresh).toHaveBeenCalledOnce();

    vi.mocked(linkTask).mockResolvedValue({ changed: false, other: 'WR-5' });
    expect(await linkTaskAction(null, form({ task: 'WR-12', other: '5', kind: 'blocks' }))).toEqual(
      { ok: true, message: 'WR-5 is linked to this task already.' },
    );
  });

  it('says why a task can’t be linked', async () => {
    vi.mocked(linkTask).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.links.alreadyLinked', { task: 'WR-5' }),
    );

    expect(
      await linkTaskAction(null, form({ task: 'WR-12', other: '5', kind: 'related' })),
    ).toEqual({
      ok: false,
      message: 'WR-5 is linked to this task already. Remove that link first to change it.',
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('unlinkTaskAction', () => {
  it('removes the link, and names the other task', async () => {
    vi.mocked(unlinkTask).mockResolvedValue({ changed: true, other: 'WR-5' });

    expect(await unlinkTaskAction(null, form({ task: 'WR-12', other: 'WR-5' }))).toEqual({
      ok: true,
      message: 'Link to WR-5 removed.',
    });
    expect(unlinkTask).toHaveBeenCalledWith(CONTEXT, worker, { task: 'WR-12', other: 'WR-5' });
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('linkRequestAction', () => {
  it('links the request typed, and names it', async () => {
    vi.mocked(linkRequestToTask).mockResolvedValue({ changed: true, request: 'AD-142' });

    expect(await linkRequestAction(null, form({ task: 'WR-12', request: '142' }))).toEqual({
      ok: true,
      message: 'AD-142 linked.',
    });
    expect(linkRequestToTask).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      request: '142',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says why a request can’t be linked', async () => {
    vi.mocked(linkRequestToTask).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.requests.full', { maximum: 20 }),
    );

    expect(await linkRequestAction(null, form({ task: 'WR-12', request: '142' }))).toEqual({
      ok: false,
      message: 'A task is linked to at most 20 requests. Remove a link first.',
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('unlinkRequestAction', () => {
  it('removes the link, and names the request as the service does', async () => {
    vi.mocked(unlinkRequestAndTask).mockResolvedValue({
      changed: true,
      request: 'AD-142',
      task: 'WR-12',
    });

    expect(await unlinkRequestAction(null, form({ task: 'WR-12', request: '142' }))).toEqual({
      ok: true,
      message: 'Link to AD-142 removed.',
    });
    expect(unlinkRequestAndTask).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      request: '142',
    });

    vi.mocked(unlinkRequestAndTask).mockResolvedValue({
      changed: false,
      request: 'AD-142',
      task: 'WR-12',
    });
    expect(await unlinkRequestAction(null, form({ task: 'WR-12', request: '142' }))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });
});
