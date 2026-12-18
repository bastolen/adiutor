/**
 * @file Tests for the action that creates a task: it sends the form's
 * fields to the service (for a subtask, the task it goes under too; for a
 * task made from a request, to the one that links them), refreshes before it redirects to the new task, so
 * the pages Next kept alive (this form, the Tasks table) are dropped; a
 * refused task does neither and says why.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { createTaskFromRequest } from '@/server/request-tasks';
import { createTask } from '@/server/tasks';

import form from '../../../../../../../tests/ui/form';
import createTaskAction from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/tasks', () => ({ createTask: vi.fn() }));
vi.mock('@/server/request-tasks', () => ({ createTaskFromRequest: vi.fn() }));

/** Someone who works on the project. */
const worker = { id: 'user-1' } as Awaited<ReturnType<typeof getActor>>;

/** The fields of the form, as the page sends it. */
const FIELDS = {
  project: 'WR',
  title: 'Draw the new banner',
  description: 'As **wide** as the page.',
  priority: 'high',
  due: '2026-12-18',
};

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(redirect).mockClear();
  vi.mocked(createTask).mockReset();
  vi.mocked(createTaskFromRequest).mockReset();
  vi.mocked(getActor).mockResolvedValue(worker);
});

describe('createTaskAction', () => {
  it('refreshes, then goes to the new task, which confirms it', async () => {
    vi.mocked(createTask).mockResolvedValue({ reference: 'WR-12' });

    await expect(createTaskAction(null, form(FIELDS))).rejects.toThrow('NEXT_REDIRECT');

    expect(createTask).toHaveBeenCalledWith({ name: 'app context' }, worker, {
      ...FIELDS,
      attachments: [],
      parent: '',
    });
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/tasks/WR-12?created=1');
    // A redirect alone would leave the form, still filled in, and the table as they were.
    expect(refresh).toHaveBeenCalledBefore(vi.mocked(redirect));
  });

  it('sends a task without a description or a due date as empty fields', async () => {
    vi.mocked(createTask).mockResolvedValue({ reference: 'WR-13' });

    await expect(
      createTaskAction(null, form({ project: 'WR', title: 'Check the links', priority: 'normal' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(createTask).toHaveBeenCalledWith({ name: 'app context' }, worker, {
      project: 'WR',
      title: 'Check the links',
      description: '',
      priority: 'normal',
      due: '',
      attachments: [],
      parent: '',
    });
  });

  it('sends the files uploaded for the description', async () => {
    vi.mocked(createTask).mockResolvedValue({ reference: 'WR-14' });
    const data = form(FIELDS);
    data.append('attachment', 'file-1');
    data.append('attachment', 'file-2');

    await expect(createTaskAction(null, data)).rejects.toThrow('NEXT_REDIRECT');

    expect(createTask).toHaveBeenCalledWith({ name: 'app context' }, worker, {
      ...FIELDS,
      attachments: ['file-1', 'file-2'],
      parent: '',
    });
  });

  it('sends the task a subtask goes under, and goes to the new subtask', async () => {
    vi.mocked(createTask).mockResolvedValue({ reference: 'WR-15' });

    await expect(createTaskAction(null, form({ ...FIELDS, parent: 'WR-3' }))).rejects.toThrow(
      'NEXT_REDIRECT',
    );

    expect(createTask).toHaveBeenCalledWith({ name: 'app context' }, worker, {
      ...FIELDS,
      attachments: [],
      parent: 'WR-3',
    });
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/tasks/WR-15?created=1');
  });

  it('makes a task from a request through the service that links them', async () => {
    vi.mocked(createTaskFromRequest).mockResolvedValue({ reference: 'WR-16' });

    await expect(createTaskAction(null, form({ ...FIELDS, request: 'AD-142' }))).rejects.toThrow(
      'NEXT_REDIRECT',
    );

    expect(createTask).not.toHaveBeenCalled();
    expect(createTaskFromRequest).toHaveBeenCalledWith(
      { name: 'app context' },
      worker,
      { ...FIELDS, attachments: [], parent: '' },
      'AD-142',
    );
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/tasks/WR-16?created=1');
  });

  it('says why a task was refused, and stays on the form as it is', async () => {
    vi.mocked(createTask).mockRejectedValue(
      new ServiceError('invalid', 'errors.projects.archived'),
    );

    expect(await createTaskAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: expect.stringContaining('archived'),
    });

    expect(refresh).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('says what is wrong with a field', async () => {
    vi.mocked(createTask).mockImplementation(async () => {
      z.string().min(1, { error: 'validation.taskTitle.empty' }).parse('');
      return { reference: 'WR-14' };
    });

    expect(await createTaskAction(null, form({ ...FIELDS, title: '' }))).toEqual({
      ok: false,
      message: 'Enter a title for the task.',
    });

    expect(redirect).not.toHaveBeenCalled();
  });
});
