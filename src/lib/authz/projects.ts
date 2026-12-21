/**
 * @file Who may do what in a project (decision 0088), as a pure function.
 *
 * A project is the staff's, and its readers come from three places, combined:
 * - staff Admins and Managers (`projects:manage`), who see and manage every
 *   project;
 * - the project's staff members, who work on it by their staff role (Finance
 *   follows it);
 * - everyone at a company given access to it, by the company's level there
 *   (Follow or Work), within what their company role allows (a Watcher only
 *   reads). Someone at two such companies gets the higher level.
 *
 * Its staff members and its companies' people are the people in the project
 * (`project:subscribe`): only they follow its tasks. The staff Admins and
 * Managers who only see it because they manage every project join it first.
 *
 * Nothing here is stored as a grant: the services work it out from the
 * project's rows and the reader's roles each time (`getProjectAccess` in
 * `src/server/projects/`), so a role change, a removal or a deactivated
 * company counts at once. Project permissions are their own set, apart from
 * a company's (`permissions.ts`), so neither can stand in for the other.
 */
import { type ProjectLevel, WORK_LEVEL } from '../projects';
import { getGlobalPermissions } from './permissions';
import { COMPANY_ROLES, type CompanyRole, PLATFORM_ROLES, type PlatformRole } from './roles';

/** Everything that can be allowed in a project. */
export const PROJECT_PERMISSIONS = [
  /** See the project, who's in it, and its tasks. */
  'project:view',
  /**
   * Subscribe to the project's tasks and be subscribed to them: the people in
   * the project, its staff members and everyone at its companies, a Watcher
   * too, never the staff who only see it because they manage every project.
   */
  'project:subscribe',
  /** Comment on the project's tasks. */
  'project:comment',
  /** Work on the project's tasks: create them, assign them, be assigned, change them. */
  'project:work',
  /** Edit what the project holds (its description), as its lead or as the staff who manage it. */
  'project:edit',
  /** Manage the project itself: its name, its lead, who's in it, archiving it. */
  'project:manage',
  /**
   * Delete what the project holds for good, such as an earlier version of a task's text (decision
   * 0099): staff Admins, also once it's archived.
   */
  'project:delete',
] as const;

/** One project permission. */
export type ProjectPermission = (typeof PROJECT_PERMISSIONS)[number];

/** A company given access to a project, as one of its people reads it. */
export interface ReaderCompany {
  /** Their role at the company. */
  role: CompanyRole;
  /** The company's level in the project. */
  level: ProjectLevel;
}

/** Who reads a project: the facts {@link getProjectPermissions} works from. */
export interface ProjectReader {
  /** Their staff role, or `null` if they aren't staff. */
  platformRole: PlatformRole | null;
  /** Whether they're one of the project's staff members (only counts for staff). */
  member: boolean;
  /**
   * Their roles at the companies given access to the project, each with its
   * level there: only active companies, which the caller leaves out
   * otherwise (members of a deactivated company lose access).
   */
  companies: readonly ReaderCompany[];
  /** Whether they're the project's lead (only counts while they work on it). */
  lead: boolean;
}

/** The project a permission check is about. */
export interface ProjectState {
  /** Whether it's archived: then it's only read, and only restoring it changes it. */
  archived: boolean;
}

/**
 * The level each staff role works in a project with, once they're one of
 * its members: the staff who work on requests work on tasks, and Finance
 * follows.
 */
const STAFF_MEMBER_LEVEL: Record<PlatformRole, ProjectLevel> = {
  platform_admin: 'work',
  manager: 'work',
  support: 'work',
  finance: 'follow',
};

/** What each company role may do with a level, from the company's level. */
const COMPANY_ROLE_TAKES_LEVEL: Record<CompanyRole, boolean> = {
  admin: true,
  client: true,
  // A Watcher follows the company's work without taking part.
  watcher: false,
};

/** What a level allows. */
const LEVEL_PERMISSIONS: Record<ProjectLevel, ProjectPermission[]> = {
  follow: ['project:view', 'project:subscribe', 'project:comment'],
  work: ['project:view', 'project:subscribe', 'project:comment', 'project:work'],
};

/** What a Watcher at a company with access may do, whatever the level: read, and follow. */
const WATCHER_PERMISSIONS: ProjectPermission[] = ['project:view', 'project:subscribe'];

/** What stays allowed in an archived project. */
const ARCHIVED_ALLOWS: readonly ProjectPermission[] = [
  'project:view',
  'project:manage',
  'project:delete',
];

/**
 * Works out what someone may do in a project.
 *
 * Rules:
 * - Staff Admins and Managers see and manage every project; they work on its
 *   tasks and follow them once they're one of its members, like the rest of
 *   the staff.
 * - A staff member works on a project by their staff role (Finance follows).
 *   Being a member counts only while they're staff.
 * - Someone at a company with access gets the company's level, a Watcher
 *   only reads and follows; the highest level of their companies counts.
 * - Only the people in the project (its staff members and its companies'
 *   people) subscribe to its tasks.
 * - The lead edits what the project holds while they work on it.
 * - Staff Admins delete what a project holds for good.
 * - An archived project is only read (and managed, to restore it, and what
 *   it holds deleted).
 *
 * @param reader - Who reads it.
 * @param project - The project.
 * @returns The set of allowed permissions; empty for someone who may not see it.
 */
export function getProjectPermissions(
  reader: ProjectReader,
  project: ProjectState,
): Set<ProjectPermission> {
  const allowed = new Set<ProjectPermission>();
  /** Adds permissions to the result. */
  const add = (permissions: readonly ProjectPermission[]) => {
    permissions.forEach((permission) => allowed.add(permission));
  };

  const everywhere = getGlobalPermissions(reader);
  if (everywhere.has('projects:manage')) {
    add(['project:view', 'project:manage', 'project:edit']);
  }
  if (everywhere.has('projects:delete')) {
    add(['project:delete']);
  }
  if (reader.platformRole !== null && reader.member) {
    add(LEVEL_PERMISSIONS[STAFF_MEMBER_LEVEL[reader.platformRole]]);
  }
  reader.companies.forEach(({ role, level }) => {
    add(COMPANY_ROLE_TAKES_LEVEL[role] ? LEVEL_PERMISSIONS[level] : WATCHER_PERMISSIONS);
  });
  if (reader.lead && allowed.has('project:work')) {
    add(['project:edit']);
  }

  if (project.archived) {
    return new Set([...allowed].filter((permission) => ARCHIVED_ALLOWS.includes(permission)));
  }
  return allowed;
}

/**
 * Whether someone may be a project's lead: anyone who works on it, a staff
 * member who works or someone at a company with Work access who isn't a
 * Watcher. The lead counts only while that holds
 * ({@link getProjectPermissions}).
 *
 * @param reader - The person, as the project reads them (their `lead` is left out).
 * @returns Whether they may lead it.
 */
export function mayLeadProject(reader: ProjectReader): boolean {
  return getProjectPermissions({ ...reader, lead: false }, { archived: false }).has('project:work');
}

/**
 * Whether someone may be one of a project's staff members: anyone on the
 * staff. Company people come in through their company's access.
 *
 * @param platformRole - Their staff role, or `null`.
 * @returns Whether they may be added.
 */
export function mayBeProjectMember(platformRole: PlatformRole | null): boolean {
  return platformRole !== null;
}

/**
 * The staff roles that work on a project's tasks once they're one of its
 * members, for the queries that list who may lead it or be assigned.
 */
export const WORKING_STAFF_ROLES: readonly PlatformRole[] = PLATFORM_ROLES.filter(
  (role) => STAFF_MEMBER_LEVEL[role] === WORK_LEVEL,
);

/**
 * The company roles that work on a project's tasks at a company with Work
 * access, for the same queries.
 */
export const WORKING_COMPANY_ROLES: readonly CompanyRole[] = COMPANY_ROLES.filter(
  (role) => COMPANY_ROLE_TAKES_LEVEL[role],
);
