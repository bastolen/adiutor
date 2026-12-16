/**
 * @file Tests for the action that creates a project: it refreshes before it
 * redirects to the new project, so the pages Next kept alive (this form, the
 * list) are dropped; a refused project does neither.
 */
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { createProject } from '@/server/projects';

import form from '../../../../../tests/ui/form';
import createProjectAction from './actions';

vi.mock('next/cache', () => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
}));
vi.mock('@/server/app-context', () => ({ default: { name: 'app context' } }));
vi.mock('@/server/authz', () => ({ getActor: vi.fn() }));
vi.mock('@/server/projects', () => ({ createProject: vi.fn() }));

/** The staff member creating the project. */
const staff = { id: 'staff-1' } as Awaited<ReturnType<typeof getActor>>;

/** The fields of the form, as the page sends it. */
const FIELDS = { name: 'Website relaunch', key: 'WR', description: 'The new site.' };

beforeEach(() => {
  vi.mocked(refresh).mockClear();
  vi.mocked(redirect).mockClear();
  vi.mocked(createProject).mockReset();
  vi.mocked(getActor).mockResolvedValue(staff);
});

describe('createProjectAction', () => {
  it('refreshes, then goes to the new project, which confirms it', async () => {
    vi.mocked(createProject).mockResolvedValue({ key: 'WR' });

    await expect(createProjectAction(null, form(FIELDS))).rejects.toThrow('NEXT_REDIRECT');

    expect(createProject).toHaveBeenCalledWith({ name: 'app context' }, staff, FIELDS);
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/projects/WR?created=1');
    // A redirect alone would leave the form, still filled in, and the list as they were.
    expect(refresh).toHaveBeenCalledBefore(vi.mocked(redirect));
  });

  it('says why a project was refused, and stays on the form as it is', async () => {
    vi.mocked(createProject).mockRejectedValue(new ServiceError('forbidden', 'errors.forbidden'));

    expect(await createProjectAction(null, form(FIELDS))).toEqual({
      ok: false,
      message: "You don't have permission to do that.",
    });

    expect(refresh).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
  });
});
