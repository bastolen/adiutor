/**
 * @file Tests for the actions of a task's Subtasks card: each sends the
 * form's fields to its service (a subtask added by its title alone with a
 * new task's defaults), refreshes the page and confirms in words naming the
 * subtask; a refusal says why and refreshes nothing. The services' own rules
 * are in `src/server/tasks`.
 */
import { refresh } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { addSubtask, createTask, removeSubtask } from '@/server/tasks';

import form from '../../../../../tests/ui/form';
import { addSubtaskAction, createSubtaskAction, removeSubtaskAction } from './subtask-actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({
  addSubtask: vi.fn(),
  createTask: vi.fn(),
  removeSubtask: vi.fn(),
}));

/** Someone who works on the project. */
const worker = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The app context the actions pass on. */
const CONTEXT = { name: 'app context' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(getActor).mockResolvedValue(worker);
  vi.mocked(addSubtask).mockReset();
  vi.mocked(createTask).mockReset();
  vi.mocked(removeSubtask).mockReset();
});

describe('createSubtaskAction', () => {
  it('creates a subtask from its title, with a new task’s defaults, and names it', async () => {
    vi.mocked(createTask).mockResolvedValue({ reference: 'WR-13' });

    expect(
      await createSubtaskAction(null, form({ task: 'WR-12', title: 'Pick the photos' })),
    ).toEqual({ ok: true, message: 'Subtask WR-13 created.' });

    expect(createTask).toHaveBeenCalledWith(CONTEXT, worker, {
      project: 'WR',
      parent: 'WR-12',
      title: 'Pick the photos',
      description: '',
      priority: 'normal',
      due: '',
    });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('finds no task for an address that names none, and says why a subtask was refused', async () => {
    expect(await createSubtaskAction(null, form({ task: 'nonsense', title: 'Hi' }))).toEqual({
      ok: false,
      message: expect.any(String),
    });
    expect(createTask).not.toHaveBeenCalled();

    vi.mocked(createTask).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.subtasks.parentIsSubtask'),
    );
    expect(await createSubtaskAction(null, form({ task: 'WR-12', title: 'Hi' }))).toEqual({
      ok: false,
      message: 'This task is a subtask itself, so it can’t have subtasks.',
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('addSubtaskAction', () => {
  it('puts the task typed under this one, and names it', async () => {
    vi.mocked(addSubtask).mockResolvedValue({ changed: true, subtask: 'WR-5' });

    expect(await addSubtaskAction(null, form({ task: 'WR-12', subtask: '#5' }))).toEqual({
      ok: true,
      message: 'WR-5 added as a subtask.',
    });

    expect(addSubtask).toHaveBeenCalledWith(CONTEXT, worker, { task: 'WR-12', subtask: '#5' });
    expect(refresh).toHaveBeenCalledOnce();

    vi.mocked(addSubtask).mockResolvedValue({ changed: false, subtask: 'WR-5' });
    expect(await addSubtaskAction(null, form({ task: 'WR-12', subtask: '5' }))).toEqual({
      ok: true,
      message: 'WR-5 is a subtask of this task already.',
    });
  });

  it('says why a task can’t be added', async () => {
    vi.mocked(addSubtask).mockRejectedValue(
      new ServiceError('invalid', 'errors.tasks.subtasks.alreadySubtask', {
        task: 'WR-5',
        parent: 'WR-2',
      }),
    );

    expect(await addSubtaskAction(null, form({ task: 'WR-12', subtask: '5' }))).toEqual({
      ok: false,
      message: 'WR-5 is a subtask of WR-2 already. Remove it there first.',
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('removeSubtaskAction', () => {
  it('takes the subtask off this task, and names it', async () => {
    vi.mocked(removeSubtask).mockResolvedValue({ changed: true, subtask: 'WR-5' });

    expect(await removeSubtaskAction(null, form({ task: 'WR-12', subtask: 'WR-5' }))).toEqual({
      ok: true,
      message: 'WR-5 removed from the subtasks.',
    });

    expect(removeSubtask).toHaveBeenCalledWith(CONTEXT, worker, {
      task: 'WR-12',
      subtask: 'WR-5',
    });
    expect(refresh).toHaveBeenCalledOnce();

    vi.mocked(removeSubtask).mockResolvedValue({ changed: false, subtask: 'WR-5' });
    expect(await removeSubtaskAction(null, form({ task: 'WR-12', subtask: 'WR-5' }))).toEqual({
      ok: true,
      message: 'Nothing changed.',
    });
  });
});
