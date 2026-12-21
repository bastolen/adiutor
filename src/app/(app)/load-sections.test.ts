/**
 * @file Tests for which sections someone gets: each module's rule decides its
 * own, and Companies and Reports take both their permission and their rule
 * (the rules themselves are tested with their modules).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlatformRole } from '@/lib/authz/roles';
import type { Actor } from '@/server/actor';
import { showsCompanies } from '@/server/people/companies';
import { showsProjects } from '@/server/projects';
import { showsReports } from '@/server/reports';
import { showsRequests } from '@/server/requests';
import { showsMyTasks } from '@/server/tasks';

import loadSections from './load-sections';

vi.mock('@/server/app-context', () => ({ default: {} }));
vi.mock('@/server/authz', async () => ({
  getGlobalPermissions: (await import('@/lib/authz/permissions')).getGlobalPermissions,
}));
vi.mock('@/server/people/companies', () => ({ showsCompanies: vi.fn() }));
vi.mock('@/server/projects', () => ({ showsProjects: vi.fn() }));
vi.mock('@/server/reports', () => ({ showsReports: vi.fn() }));
vi.mock('@/server/requests', () => ({ showsRequests: vi.fn() }));
vi.mock('@/server/tasks', () => ({ showsMyTasks: vi.fn() }));

/** The modules' rules. */
const RULES = [showsRequests, showsProjects, showsMyTasks, showsCompanies, showsReports];

/**
 * Someone with a staff role, or a company user.
 *
 * @param platformRole - The staff role, or `null`.
 * @returns The actor, with only what the loader reads.
 */
const actorWith = (platformRole: PlatformRole | null) => ({ platformRole }) as Actor;

describe('loadSections', () => {
  beforeEach(() => {
    RULES.forEach((rule) => vi.mocked(rule).mockResolvedValue(true));
  });

  it('gives a staff Admin every section when each has something in it', async () => {
    expect(await loadSections(actorWith('platform_admin'))).toEqual({
      requests: true,
      projects: true,
      myTasks: true,
      staff: ['users', 'companies', 'reports', 'settings', 'logs'],
    });
  });

  it('leaves out Companies and Reports while their rules say so', async () => {
    vi.mocked(showsCompanies).mockResolvedValue(false);
    expect((await loadSections(actorWith('support'))).staff).toEqual(['users', 'reports']);

    vi.mocked(showsReports).mockResolvedValue(false);
    expect((await loadSections(actorWith('support'))).staff).toEqual(['users']);
  });

  it('follows the rules of Requests, Projects and My tasks', async () => {
    [showsRequests, showsProjects, showsMyTasks].forEach((rule) =>
      vi.mocked(rule).mockResolvedValue(false),
    );
    expect(await loadSections(actorWith('finance'))).toMatchObject({
      requests: false,
      projects: false,
      myTasks: false,
    });
  });

  it('never gives a company user a staff section', async () => {
    expect((await loadSections(actorWith(null))).staff).toEqual([]);
  });
});
