/**
 * @file Who reads a project and what they may do there (decision 0088): the
 * project's rows and the reader's roles, worked out with the pure rules of
 * `src/lib/authz/projects.ts` whenever a project is read or changed, never
 * stored as a grant. A project someone may not see is "not found" to them,
 * like a company, and so is every project while projects are off.
 */
import { and, asc, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { company, membership, project, projectCompany, projectMember, user } from '@/db/schema';
import {
  getProjectPermissions,
  type ProjectPermission,
  type ProjectReader,
  type ReaderCompany,
  WORKING_COMPANY_ROLES,
  WORKING_STAFF_ROLES,
} from '@/lib/authz/projects';
import { type CompanyRole, PLATFORM_ROLES, type PlatformRole } from '@/lib/authz/roles';
import { WORK_LEVEL } from '@/lib/projects';
import { projectKeySchema } from '@/lib/validation';

import { assertNotSignedInAs, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { forbiddenError, notFoundError, ServiceError } from '../errors';
import { lockCompanyCopies } from '../forget-company-copies';
import { assertProjectsOn } from './setting';

/** A project as its row holds it. */
export type ProjectRow = typeof project.$inferSelect;

/** A project together with what the actor may do there. */
export interface ProjectAccess {
  /** The project. */
  project: ProjectRow;
  /** The actor's permissions there. */
  permissions: Set<ProjectPermission>;
  /**
   * What they could do there if it weren't archived: the same as
   * `permissions` while it isn't. A change they could make once it's restored
   * is refused as "archived" rather than "forbidden".
   */
  permissionsIfActive: Set<ProjectPermission>;
}

/**
 * The key a project's address names, read as a key is stored (trimmed, in
 * capitals), so `/projects/web` finds WEB. Anything that can't be a key
 * names no project, without asking the database.
 *
 * @param keyRef - The key as given (unvalidated input is fine).
 * @returns The key, or `null` when it can't be one.
 */
function keyNamedBy(keyRef: string): string | null {
  const parsed = projectKeySchema.safeParse(keyRef);
  return parsed.success ? parsed.data : null;
}

/**
 * The companies given access to a project that someone is at, each with
 * their role there and the company's level, leaving out deactivated
 * companies (whose members lose access). The one exception is the reader of
 * a copy of a company's data (decisions 0102 and 0103), who still reads the
 * projects of the company it's made for while that's deactivated.
 *
 * @param db - The database, or the change's transaction.
 * @param projectId - The project.
 * @param memberships - Their role per company ID.
 * @param readsForCopyOf - For the reader of a copy, the company it's made for.
 * @returns Their roles at the project's active companies.
 */
async function readerCompanies(
  db: DatabaseOrTransaction,
  projectId: string,
  memberships: Readonly<Record<string, CompanyRole>>,
  readsForCopyOf: string | undefined,
): Promise<ReaderCompany[]> {
  const companyIds = Object.keys(memberships);
  if (companyIds.length === 0) {
    return [];
  }
  const rows = await db
    .select({ companyId: projectCompany.companyId, level: projectCompany.level })
    .from(projectCompany)
    .innerJoin(company, eq(company.id, projectCompany.companyId))
    .where(
      and(
        eq(projectCompany.projectId, projectId),
        inArray(projectCompany.companyId, companyIds),
        readsForCopyOf === undefined
          ? isNull(company.deactivatedAt)
          : or(isNull(company.deactivatedAt), eq(company.id, readsForCopyOf)),
      ),
    );
  return rows.flatMap(({ companyId, level }) => {
    const role = memberships[companyId];
    return role ? [{ role, level }] : [];
  });
}

/**
 * Whether someone is one of a project's staff members.
 *
 * @param db - The database, or the change's transaction.
 * @param projectId - The project.
 * @param userId - The person.
 * @returns Whether they are.
 */
async function isMember(
  db: DatabaseOrTransaction,
  projectId: string,
  userId: string,
): Promise<boolean> {
  const [found] = await db
    .select({ id: projectMember.id })
    .from(projectMember)
    .where(and(eq(projectMember.projectId, projectId), eq(projectMember.userId, userId)));
  return found !== undefined;
}

/**
 * Works out how a project reads someone: their staff role, whether they're
 * one of its members, their roles at its active companies and whether
 * they're its lead.
 *
 * @param db - The database, or the change's transaction.
 * @param found - The project.
 * @param person - Who reads it.
 * @param person.id - Their user ID.
 * @param person.platformRole - Their staff role, or `null`.
 * @param person.memberships - Their role per company ID.
 * @param person.readsForCopyOf - For the reader of a copy of a company's data, the company it's
 *   made for, whose projects it still reads while that's deactivated.
 * @returns The facts {@link getProjectPermissions} works from.
 */
export async function projectReaderOf(
  db: DatabaseOrTransaction,
  found: Pick<ProjectRow, 'id' | 'leadId'>,
  person: {
    id: string;
    platformRole: PlatformRole | null;
    memberships: Readonly<Record<string, CompanyRole>>;
    readsForCopyOf?: string;
  },
): Promise<ProjectReader> {
  // One after the other: a transaction runs one query at a time.
  const member = person.platformRole === null ? false : await isMember(db, found.id, person.id);
  const companies = await readerCompanies(db, found.id, person.memberships, person.readsForCopyOf);
  return {
    platformRole: person.platformRole,
    member,
    companies,
    lead: found.leadId === person.id,
  };
}

/**
 * The actor's permissions in a project that was looked up: "not found" for
 * one that wasn't there and for one they may not see.
 *
 * @param db - The database.
 * @param actor - The acting user.
 * @param found - The project, or `undefined` when there was none.
 * @returns The project and permissions.
 * @throws {ServiceError} `not_found` if it isn't there, isn't visible or is being deleted.
 */
async function accessTo(
  db: DatabaseOrTransaction,
  actor: Actor,
  found: ProjectRow | undefined,
): Promise<ProjectAccess> {
  // A project that's being deleted is gone for everyone (decision 0100).
  if (!found || found.deletionStartedAt !== null) {
    throw notFoundError();
  }
  const reader = await projectReaderOf(db, found, actor);
  const permissions = getProjectPermissions(reader, { archived: found.archivedAt !== null });
  if (!permissions.has('project:view')) {
    throw notFoundError();
  }
  return {
    project: found,
    permissions,
    permissionsIfActive: getProjectPermissions(reader, { archived: false }),
  };
}

/**
 * Loads a project and the actor's permissions in it. A project the actor may
 * not see is reported as not found, so its existence isn't revealed, and so
 * is every project while projects are off.
 *
 * @param db - The database.
 * @param actor - The acting user.
 * @param keyRef - The project's key, as its address names it (unvalidated input is fine).
 * @returns The project and permissions.
 * @throws {ServiceError} `not_found` if it doesn't exist or isn't visible.
 */
export async function getProjectAccess(
  db: DatabaseOrTransaction,
  actor: Actor,
  keyRef: string,
): Promise<ProjectAccess> {
  const key = keyNamedBy(keyRef);
  if (key === null) {
    throw notFoundError();
  }
  await assertProjectsOn(db);
  const [found] = await db.select().from(project).where(eq(project.key, key));
  return accessTo(db, actor, found);
}

/**
 * Loads a project by its ID and the actor's permissions in it, as
 * {@link getProjectAccess} does by its key: for a row of another module that
 * points at the project (a task's file, found by its own ID).
 *
 * @param db - The database.
 * @param actor - The acting user.
 * @param projectId - The project's ID.
 * @returns The project and permissions.
 * @throws {ServiceError} `not_found` if it doesn't exist or isn't visible, or projects are off.
 */
export async function getProjectAccessById(
  db: DatabaseOrTransaction,
  actor: Actor,
  projectId: string,
): Promise<ProjectAccess> {
  await assertProjectsOn(db);
  const [found] = await db.select().from(project).where(eq(project.id, projectId));
  return accessTo(db, actor, found);
}

/**
 * Refuses a change the actor may not make: as "archived" when they could
 * make it once the project is restored, else as "forbidden".
 *
 * @param permissions - What they may do there.
 * @param permissionsIfActive - What they could do if it weren't archived.
 * @param permission - The permission the change needs.
 * @throws {ServiceError} `invalid` with `errors.projects.archived`, or `forbidden`.
 */
function assertProjectPermission(
  permissions: Set<ProjectPermission>,
  permissionsIfActive: Set<ProjectPermission>,
  permission: ProjectPermission,
): void {
  if (permissions.has(permission)) {
    return;
  }
  if (permissionsIfActive.has(permission)) {
    throw new ServiceError('invalid', 'errors.projects.archived');
  }
  throw forbiddenError();
}

/**
 * The condition that a company joined in a query still lets its people in:
 * it's active, or it's the company a copy's reader is made for (decisions 0102
 * and 0103), which still reads it while it's deactivated.
 *
 * @param actor - The reader.
 * @returns The condition on `company`.
 */
function activeOrCopied(actor: Pick<Actor, 'readsForCopyOf'>): SQL {
  return actor.readsForCopyOf === undefined
    ? sql`${company.deactivatedAt} is null`
    : sql`(${company.deactivatedAt} is null or ${company.id} = ${actor.readsForCopyOf})`;
}

/**
 * The condition that keeps the projects someone may see, for lists: every
 * project for the staff who manage projects, otherwise the ones they're a
 * staff member of and the ones an active company of theirs has access to.
 * Never one that's being deleted, which is gone for everyone (decision 0100).
 *
 * @param actor - The acting user.
 * @returns The condition on `project`.
 */
export function visibleProjects(actor: Actor): SQL {
  if (getGlobalPermissions(actor).has('projects:manage')) {
    return sql`${project.deletionStartedAt} is null`;
  }
  const ways: SQL[] = [];
  if (actor.platformRole !== null) {
    ways.push(
      sql`exists (select 1 from ${projectMember} where ${projectMember.projectId} = ${project.id} and ${projectMember.userId} = ${actor.id})`,
    );
  }
  const companyIds = Object.keys(actor.memberships);
  if (companyIds.length > 0) {
    ways.push(
      sql`exists (select 1 from ${projectCompany} inner join ${company} on ${company.id} = ${projectCompany.companyId} where ${projectCompany.projectId} = ${project.id} and ${activeOrCopied(actor)} and ${inArray(projectCompany.companyId, companyIds)})`,
    );
  }
  return ways.length === 0
    ? sql`false`
    : sql`(${project.deletionStartedAt} is null and (${sql.join(ways, sql` or `)}))`;
}

/**
 * The columns of an account the conditions below read: the `user` table, or
 * an alias of it in a query that joins someone's account under another name.
 */
export interface PersonColumns {
  /** Their user ID. */
  id: AnyPgColumn;
  /** Their staff role. */
  platformRole: AnyPgColumn;
  /** When their account was deactivated. */
  deactivatedAt: AnyPgColumn;
}

/**
 * The condition that someone is one of a project's staff members by a staff
 * role in a list: being a member counts only while they're on the staff.
 *
 * @param person - Their account's columns.
 * @param projectId - The project: a column of the query, or its ID.
 * @param roles - The staff roles that count.
 * @returns The condition.
 */
function staffMemberSql(
  person: PersonColumns,
  projectId: AnyPgColumn | string,
  roles: readonly PlatformRole[],
): SQL {
  return sql`(${inArray(person.platformRole, [...roles])} and exists (select 1 from ${projectMember} where ${projectMember.projectId} = ${projectId} and ${projectMember.userId} = ${person.id}))`;
}

/**
 * The condition that someone is at an active company with access to a
 * project: in any role at any level (`in`), in a role that takes part at any
 * level (`comment`: not a Watcher), or only where they work on it (`work`).
 *
 * @param person - Their account's columns.
 * @param projectId - The project: a column of the query, or its ID.
 * @param takes - What they take part in there.
 * @returns The condition.
 */
function atCompanySql(
  person: PersonColumns,
  projectId: AnyPgColumn | string,
  takes: 'in' | 'comment' | 'work',
): SQL {
  const roles =
    takes === 'in' ? sql`` : sql` and ${inArray(membership.role, [...WORKING_COMPANY_ROLES])}`;
  const level = takes === 'work' ? sql` and ${projectCompany.level} = ${WORK_LEVEL}` : sql``;
  return sql`exists (select 1 from ${projectCompany} inner join ${company} on ${company.id} = ${projectCompany.companyId} inner join ${membership} on ${membership.companyId} = ${projectCompany.companyId} where ${projectCompany.projectId} = ${projectId} and ${company.deactivatedAt} is null and ${membership.userId} = ${person.id}${level}${roles})`;
}

/**
 * The condition that someone works on a project now (`project:work` as
 * `getProjectPermissions` decides it, archiving aside): an active account
 * that's one of its staff members in a staff role that works, or an Admin
 * or Client at an active company with Work access. For queries over
 * accounts: who may lead it, be assigned to its tasks, or still counts as
 * an assignee.
 *
 * @param person - Their account's columns: `user`, or an alias of it.
 * @param projectId - The project: a column of the query, or its ID.
 * @returns The condition.
 */
export function worksOnProjectSql(person: PersonColumns, projectId: AnyPgColumn | string): SQL {
  return sql`(${person.deactivatedAt} is null and (${staffMemberSql(person, projectId, WORKING_STAFF_ROLES)} or ${atCompanySql(person, projectId, 'work')}))`;
}

/**
 * The condition that someone may comment on a project's tasks now
 * (`project:comment` as `getProjectPermissions` decides it, archiving
 * aside): an active account that's one of its staff members, Finance too,
 * or an Admin or Client at an active company with access, never a Watcher.
 * Whoever works on it comments too.
 *
 * @param person - Their account's columns: `user`, or an alias of it.
 * @param projectId - The project: a column of the query, or its ID.
 * @returns The condition.
 */
export function commentsOnProjectSql(person: PersonColumns, projectId: AnyPgColumn | string): SQL {
  return sql`(${person.deactivatedAt} is null and (${staffMemberSql(person, projectId, PLATFORM_ROLES)} or ${atCompanySql(person, projectId, 'comment')}))`;
}

/**
 * The condition that someone is in a project now (`project:subscribe` as
 * `getProjectPermissions` decides it): an active account that's one of its
 * staff members, or someone at an active company with access, a Watcher
 * too. Never the staff who only read it because they manage every project.
 * For queries over accounts: who may be subscribed to its tasks or
 * mentioned in them, and who still counts as a subscriber.
 *
 * @param person - Their account's columns: `user`, or an alias of it.
 * @param projectId - The project: a column of the query, or its ID.
 * @returns The condition.
 */
export function inProjectSql(person: PersonColumns, projectId: AnyPgColumn | string): SQL {
  return sql`(${person.deactivatedAt} is null and (${staffMemberSql(person, projectId, PLATFORM_ROLES)} or ${atCompanySql(person, projectId, 'in')}))`;
}

/** What {@link lockProjectForChange} found inside the change's transaction. */
export interface LockedProject {
  /** The project, as locked. */
  project: ProjectRow;
  /** The actor's permissions there, worked out from the locked rows. */
  permissions: Set<ProjectPermission>;
  /** The users locked with the actor (`alsoLock`), by ID, with their staff role; gone ones are left out. */
  users: Map<string, { platformRole: PlatformRole | null; deactivatedAt: Date | null }>;
}

/** Options for {@link lockProjectForChange}. */
interface LockOptions {
  /** Other users to lock `FOR SHARE` with the actor, in one statement (see "Lock order"). */
  alsoLock?: readonly string[];
  /**
   * Whether the change may come from someone's company access (the lead
   * editing a description), so the actor's memberships are locked too.
   * Without it only their staff role counts, as for what only the staff who
   * manage projects may do.
   */
  throughCompanies?: boolean;
  /**
   * How the project's row is locked: `no key update` (the default) for a
   * change to the project itself, or to what only one change at a time may
   * touch (the number its next task takes); `share` for a change to one of
   * its tasks, so changes to different tasks don't wait for each other while
   * each still waits for a change to who's in the project, which takes the
   * row `FOR NO KEY UPDATE`.
   */
  projectLock?: 'no key update' | 'share';
  /**
   * Whether the change deletes something for good, so the lock of the copies
   * of companies' data (`lockCompanyCopies`) is taken before the project's
   * row, as step 6 of "Lock order" has it (decision 0103).
   */
  forgetsCopies?: boolean;
}

/**
 * Checks the actor's rights in a project again inside a change's
 * transaction, as they are now rather than as the request loaded them, and
 * locks the project for the change. It must be the first statement of the
 * transaction, and takes its locks in the order every transaction does (see
 * "Lock order" in `docs/security-measures.md`):
 *
 * 1. the actor's `user` row, with `alsoLock`'s, in ID order, `FOR SHARE`;
 * 2. with `throughCompanies`, the actor's `membership` rows `FOR SHARE`, in ID order;
 * 3. with `forgetsCopies`, the `company-copies` advisory lock (`lockCompanyCopies`, step 6 of
 *    "Lock order"), for a deletion for good;
 * 4. the `project` row `FOR NO KEY UPDATE`, or `FOR SHARE` for a change to one of its tasks
 *    (`projectLock`), before the task's own row.
 *
 * Every change to who's in a project (its members, its companies, its lead)
 * takes the project's row first, so the member and company rows read after
 * it are as they'll stay until this change commits. The companies' own rows
 * are read, not locked (they come first in the lock order), like a request
 * change reads its company.
 *
 * @param tx - The change's transaction.
 * @param actor - The acting user.
 * @param projectId - The project (an ID already found through {@link getProjectAccess}).
 * @param permission - The permission the change needs.
 * @param options - Options.
 * @param options.alsoLock - Other users to lock with the actor.
 * @param options.throughCompanies - Lock and count the actor's memberships too.
 * @param options.projectLock - How the project's row is locked.
 * @param options.forgetsCopies - Take the lock of the copies of companies' data before the
 *   project's row: the change deletes something for good and calls `forgetProjectCopies`.
 * @returns The locked project, the actor's permissions and the locked users.
 * @throws {ServiceError} `forbidden` when the actor is gone, deactivated or without the
 *   permission by now, `invalid` (`errors.projects.archived`) when only its being archived stands
 *   in the way; `not_found` when the project is gone or being deleted, or projects are off.
 */
export async function lockProjectForChange(
  tx: DatabaseTransaction,
  actor: Pick<Actor, 'id'>,
  projectId: string,
  permission: ProjectPermission,
  {
    alsoLock = [],
    throughCompanies = false,
    projectLock = 'no key update',
    forgetsCopies = false,
  }: LockOptions = {},
): Promise<LockedProject> {
  const rows = await tx
    .select({ id: user.id, platformRole: user.platformRole, deactivatedAt: user.deactivatedAt })
    .from(user)
    .where(inArray(user.id, [...new Set([actor.id, ...alsoLock])]))
    .orderBy(asc(user.id))
    .for('share');
  const users = new Map(
    rows.map(({ id, platformRole, deactivatedAt }) => [
      id,
      { platformRole: platformRole ?? null, deactivatedAt },
    ]),
  );
  const self = users.get(actor.id);
  if (!self || self.deactivatedAt !== null) {
    throw forbiddenError();
  }

  const memberships: Record<string, CompanyRole> = {};
  if (throughCompanies) {
    const own = await tx
      .select({ companyId: membership.companyId, role: membership.role })
      .from(membership)
      .where(eq(membership.userId, actor.id))
      .orderBy(asc(membership.id))
      .for('share');
    own.forEach(({ companyId, role }) => {
      memberships[companyId] = role;
    });
  }

  if (forgetsCopies) {
    await lockCompanyCopies(tx);
  }
  const [found] = await tx.select().from(project).where(eq(project.id, projectId)).for(projectLock);
  if (!found || found.deletionStartedAt !== null) {
    throw notFoundError();
  }
  await assertProjectsOn(tx);
  const reader = await projectReaderOf(tx, found, {
    id: actor.id,
    platformRole: self.platformRole,
    memberships,
  });
  const permissions = getProjectPermissions(reader, { archived: found.archivedAt !== null });
  assertProjectPermission(
    permissions,
    getProjectPermissions(reader, { archived: false }),
    permission,
  );
  return { project: found, permissions, users };
}

/**
 * Checks that a change may be made: not signed in as someone else (projects
 * are read-only then), and the permission held as the request loaded it.
 * The change's transaction checks again with {@link lockProjectForChange}.
 *
 * @param actor - The acting user.
 * @param access - What they may do in the project.
 * @param permission - The permission the change needs.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `invalid` (`errors.projects.archived`) when
 *   only its being archived stands in the way.
 */
export function assertMayChange(
  actor: Actor,
  access: ProjectAccess,
  permission: ProjectPermission,
): void {
  assertNotSignedInAs(actor);
  assertProjectPermission(access.permissions, access.permissionsIfActive, permission);
}

/**
 * Refuses a change to what an archived project holds or who's in it: it's
 * only read until it's restored.
 *
 * @param found - The project, as locked.
 * @throws {ServiceError} `invalid` with `errors.projects.archived`.
 */
export function assertNotArchived(found: Pick<ProjectRow, 'archivedAt'>): void {
  if (found.archivedAt !== null) {
    throw new ServiceError('invalid', 'errors.projects.archived');
  }
}
