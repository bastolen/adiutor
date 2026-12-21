/**
 * @file Which sections of the app someone gets in the menu (`Navigation`) and
 * on the dashboard, decided once for both (decision 0101): a section shows
 * when its page opens for them and there is something in it, or they may add
 * something. Each rule lives with its module (`showsRequests`,
 * `showsProjects`, `showsMyTasks`, `showsCompanies`, `showsReports`); the
 * staff sections that are never empty need only their permission
 * (`staff-sections.ts`). It's tidiness, never the check: every page and
 * service decides for itself who may open it.
 */
import { cache } from 'react';

import type { Actor } from '@/server/actor';
import appContext from '@/server/app-context';
import { getGlobalPermissions } from '@/server/authz';
import { showsCompanies } from '@/server/people/companies';
import { showsProjects } from '@/server/projects';
import { showsReports } from '@/server/reports';
import { showsRequests } from '@/server/requests';
import { showsMyTasks } from '@/server/tasks';

import { type StaffSectionKey, staffSectionKeys } from './staff-sections';

/** The sections someone gets. */
export interface ShownSections {
  /** Whether they get Requests. */
  requests: boolean;
  /** Whether they get Projects. */
  projects: boolean;
  /** Whether they get My tasks in the menu (its tile shows only with open tasks). */
  myTasks: boolean;
  /** The staff sections they get, in order; none for company users. */
  staff: StaffSectionKey[];
}

/**
 * Works out which sections someone gets. Cached for the request, so the menu
 * and the dashboard ask once and can't differ (`getActor` gives both the same
 * actor object).
 *
 * @param actor - The signed-in user.
 * @returns Their sections.
 */
const loadSections = cache(async (actor: Actor): Promise<ShownSections> => {
  const [requests, projects, myTasks, companies, reports] = await Promise.all([
    showsRequests(appContext, actor),
    showsProjects(appContext, actor),
    showsMyTasks(appContext, actor),
    showsCompanies(appContext, actor),
    showsReports(appContext, actor),
  ]);
  const empty = new Set<StaffSectionKey>([
    ...(companies ? [] : ['companies' as const]),
    ...(reports ? [] : ['reports' as const]),
  ]);
  return {
    requests,
    projects,
    myTasks,
    staff: staffSectionKeys(getGlobalPermissions(actor)).filter((key) => !empty.has(key)),
  };
});

export default loadSections;
