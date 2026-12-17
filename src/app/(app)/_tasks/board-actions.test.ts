/**
 * @file Tests for a project's board's action that moves a card: it sends
 * the status the board showed the card in, refreshes the board, and names
 * the task and its new lane; a move from a board that's out of date
 * refreshes it too and says why it was refused. The service's own rules
 * are in `src/server/tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { changeTaskStatus } from '@/server/tasks';

import { moveTaskAction } from './board-actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({ changeTaskStatus: vi.fn() }));

/** Someone who works on the project, moving the card. */
const worker = { id: 'worker-1' } as Awaited<ReturnType<typeof getActor>>;

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(changeTaskStatus).mockReset();
  vi.mocked(getActor).mockResolvedValue(worker);
});

describe('moveTaskAction', () => {
  it('moves the card from the lane the board showed, refreshes, and names where it went', async () => {
    vi.mocked(changeTaskStatus).mockResolvedValue({ changed: true });

    expect(await moveTaskAction({ task: 'WEB-12', status: 'in_review', from: 'todo' })).toEqual({
      ok: true,
      message: 'WEB-12 moved to In review.',
    });
    expect(changeTaskStatus).toHaveBeenCalledWith({ name: 'app context' }, worker, {
      task: 'WEB-12',
      from: 'todo',
      to: 'in_review',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('names the task as people see it, whatever case the browser sent', async () => {
    vi.mocked(changeTaskStatus).mockResolvedValue({ changed: true });

    expect(await moveTaskAction({ task: 'web-7', status: 'done', from: 'in_review' })).toEqual({
      ok: true,
      message: 'WEB-7 moved to Done.',
    });
    expect(vi.mocked(changeTaskStatus).mock.calls[0]?.[2]).toMatchObject({ task: 'WEB-7' });
  });

  it('refreshes the board and says why when the task changed meanwhile', async () => {
    vi.mocked(changeTaskStatus).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.changed'),
    );

    expect(await moveTaskAction({ task: 'WEB-12', status: 'done', from: 'todo' })).toEqual({
      ok: false,
      message: 'This task changed in the meantime. Check it and try again.',
    });
    // So the board shows the card where it is now.
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('leaves the board as it is for any other refusal', async () => {
    vi.mocked(changeTaskStatus).mockRejectedValue(
      new ServiceError('forbidden', 'errors.forbidden'),
    );

    expect(await moveTaskAction({ task: 'WEB-12', status: 'todo', from: 'done' })).toMatchObject({
      ok: false,
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('treats what isn’t a move as a task that isn’t found, without asking the service', async () => {
    await Promise.all(
      [
        null,
        'WEB-12',
        { task: 12, status: 'done', from: 'todo' },
        { task: 'WEB-012', status: 'done', from: 'todo' },
        { task: 'WEB-12' },
      ].map(async (input) => {
        expect(
          await moveTaskAction(input as unknown as Parameters<typeof moveTaskAction>[0]),
        ).toMatchObject({ ok: false });
      }),
    );
    expect(changeTaskStatus).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
