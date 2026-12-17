/**
 * @file Tests for the action behind the list of people at "@" in a task's
 * texts: what it takes from the browser, what it gives back, and that a task
 * or project the viewer may not write in has nobody to mention. Who may be
 * mentioned is the service's (`src/server/tasks/mentions.int.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { forbiddenError, notFoundError } from '@/server/errors';
import getStaffName from '@/server/people/staff-name';
import { listTaskMentionable } from '@/server/tasks';

import { taskMentionChoicesAction } from './mention-actions';

vi.mock('@/server/app-context', () => ({ default: { db: 'the database' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/people/staff-name', () => ({ default: vi.fn() }));
vi.mock('@/server/tasks', () => ({ listTaskMentionable: vi.fn() }));

/** Whoever is writing. */
const writer = { id: 'client-1' } as Awaited<ReturnType<typeof getActor>>;

beforeEach(() => {
  vi.mocked(listTaskMentionable).mockReset();
  vi.mocked(getActor).mockResolvedValue(writer);
  vi.mocked(getStaffName).mockResolvedValue('Adiutor Tests');
});

describe('taskMentionChoicesAction', () => {
  it('gives the people who can be mentioned in a task, the staff with the staff’s name as their label', async () => {
    vi.mocked(listTaskMentionable).mockResolvedValue([
      { key: 'key-of-casey', name: 'Casey Client', staff: false },
      { key: 'key-of-sam', name: 'Sam Support', staff: true },
    ]);

    expect(await taskMentionChoicesAction({ task: 'WR-12' })).toEqual([
      { key: 'key-of-casey', name: 'Casey Client', label: null },
      { key: 'key-of-sam', name: 'Sam Support', label: 'Adiutor Tests' },
    ]);
    expect(listTaskMentionable).toHaveBeenCalledWith({ db: 'the database' }, writer, {
      task: 'WR-12',
    });
  });

  it('asks for a project’s people for a task that isn’t created yet', async () => {
    vi.mocked(listTaskMentionable).mockResolvedValue([]);

    expect(await taskMentionChoicesAction({ project: 'WR' })).toEqual([]);

    expect(listTaskMentionable).toHaveBeenCalledWith({ db: 'the database' }, writer, {
      project: 'WR',
    });
  });

  it('passes on nothing but the task or the project it was asked about', async () => {
    vi.mocked(listTaskMentionable).mockResolvedValue([]);

    await taskMentionChoicesAction({ task: 'WR-12', project: 'OTHER', admin: true });

    expect(listTaskMentionable).toHaveBeenCalledWith({ db: 'the database' }, writer, {
      task: 'WR-12',
    });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a text', 'WR-12'],
    ['a number for a task', { task: 12 }],
    ['something else', { request: '142' }],
  ])('gives nobody for %s, without asking', async (_name, where) => {
    expect(await taskMentionChoicesAction(where)).toEqual([]);
    expect(listTaskMentionable).not.toHaveBeenCalled();
    expect(getActor).not.toHaveBeenCalled();
  });

  it.each([
    ['may not see', notFoundError()],
    ['may not write in', forbiddenError()],
  ])('gives nobody for a task the viewer %s', async (_name, error) => {
    vi.mocked(listTaskMentionable).mockRejectedValue(error);

    expect(await taskMentionChoicesAction({ task: 'WR-12' })).toEqual([]);
  });

  it('lets any other failure through', async () => {
    vi.mocked(listTaskMentionable).mockRejectedValue(new Error('The database is down.'));

    await expect(taskMentionChoicesAction({ task: 'WR-12' })).rejects.toThrow(
      'The database is down.',
    );
  });
});
