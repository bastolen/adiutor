/**
 * @file Tests for the actions of the time logged on a task: each sends the
 * form's fields to its service, refreshes the page and confirms; a refusal
 * says why and refreshes nothing, but for a correction or removal someone
 * else's change came before, which refreshes the page to show the time as it
 * is. The services' own rules are in `src/server/tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { changeTaskTime, logTaskTime, removeTaskTime } from '@/server/tasks';

import form from '../../../../../tests/ui/form';
import { changeTaskTimeAction, logTaskTimeAction, removeTaskTimeAction } from './time-actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({
  changeTaskTime: vi.fn(),
  logTaskTime: vi.fn(),
  removeTaskTime: vi.fn(),
}));

/** Someone who works on the project. */
const worker = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The app context the actions pass on. */
const CONTEXT = { name: 'app context' };

/** The time the forms name. */
const TIME = '019b0000-0000-7000-8000-000000000001';

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(getActor).mockResolvedValue(worker);
  vi.mocked(changeTaskTime).mockReset();
  vi.mocked(logTaskTime).mockReset();
  vi.mocked(removeTaskTime).mockReset();
});

describe('logTaskTimeAction', () => {
  /** The dialog's fields. */
  const FIELDS = {
    task: 'WR-12',
    worker: 'pat-key',
    day: '2026-12-12',
    hours: '1',
    minutes: '30',
    description: 'Drew the banner',
  };

  it('logs the time typed, for the person chosen, and confirms', async () => {
    vi.mocked(logTaskTime).mockResolvedValue({ id: TIME });

    expect(await logTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Time logged.',
    });

    expect(logTaskTime).toHaveBeenCalledWith(CONTEXT, worker, FIELDS);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('logs the reader’s own time when no one is chosen', async () => {
    vi.mocked(logTaskTime).mockResolvedValue({ id: TIME });
    const own = Object.fromEntries(Object.entries(FIELDS).filter(([name]) => name !== 'worker'));

    await logTaskTimeAction(null, form(own));

    expect(logTaskTime).toHaveBeenCalledWith(CONTEXT, worker, { ...own, worker: '' });
  });

  it('says why the time was refused, and refreshes nothing', async () => {
    vi.mocked(logTaskTime).mockRejectedValue(new ServiceError('invalid', 'errors.time.amount'));

    expect(await logTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: expect.stringContaining('time'),
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('changeTaskTimeAction', () => {
  /** The dialog's fields. */
  const FIELDS = {
    task: 'WR-12',
    time: TIME,
    version: '3',
    day: '2026-12-12',
    hours: '2',
    minutes: '',
    description: 'Drew the banner',
  };

  it('sends the time as it should be with the version it started from, and confirms', async () => {
    vi.mocked(changeTaskTime).mockResolvedValue({ changed: true });

    expect(await changeTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Time changed.',
    });

    expect(changeTaskTime).toHaveBeenCalledWith(CONTEXT, worker, { ...FIELDS, version: 3 });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('says so when nothing changed', async () => {
    vi.mocked(changeTaskTime).mockResolvedValue({ changed: false });

    expect(await changeTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });

  it('sends a version that isn’t one as one that can’t match', async () => {
    vi.mocked(changeTaskTime).mockResolvedValue({ changed: false });

    await changeTaskTimeAction(null, form({ ...FIELDS, version: 'x' }));

    expect(changeTaskTime).toHaveBeenCalledWith(CONTEXT, worker, { ...FIELDS, version: -1 });
  });

  it('refreshes the page when the time changed meanwhile, and says to close the dialog', async () => {
    vi.mocked(changeTaskTime).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.time.changed'),
    );

    expect(await changeTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: false,
      message:
        'Someone changed or removed this time in the meantime. Close this dialog to see it, then try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('removeTaskTimeAction', () => {
  /** The menu's fields. */
  const FIELDS = { task: 'WR-12', time: TIME, version: '2' };

  it('removes the time with the version the page showed, and confirms', async () => {
    vi.mocked(removeTaskTime).mockResolvedValue(undefined);

    expect(await removeTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: true,
      message: 'Time removed.',
    });

    expect(removeTaskTime).toHaveBeenCalledWith(CONTEXT, worker, { ...FIELDS, version: 2 });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes the page when the time changed meanwhile, and names no dialog', async () => {
    vi.mocked(removeTaskTime).mockRejectedValue(
      new ServiceError('conflict', 'errors.tasks.time.changed'),
    );

    // The confirmation has closed by the time this shows.
    expect(await removeTaskTimeAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: 'Someone changed or removed this time in the meantime. Check it and try again.',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('refreshes nothing for a refusal that isn’t a conflict', async () => {
    vi.mocked(removeTaskTime).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await removeTaskTimeAction(null, form(FIELDS))).toMatchObject({ ok: false });
    expect(refresh).not.toHaveBeenCalled();
  });
});
