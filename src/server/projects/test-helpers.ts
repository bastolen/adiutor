/**
 * @file The test context shared by the integration tests of projects, and
 * helpers that turn projects on, store projects and who's in them directly
 * (for tests about reading them), and build the readers a project can have:
 * the staff on it or not, and people at companies with each level.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { company, project, projectCompany, projectMember } from '@/db/schema';
import type { CompanyRole, PlatformRole } from '@/lib/authz/roles';
import { firstRow } from '@/lib/defined';
import type { ProjectLevel } from '@/lib/projects';

import {
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';

/**
 * The context every projects test file shares: one database client, emptied
 * before each test, as when a file called `setupTestContext()` itself.
 */
export const { ctx, db } = setupTestContext();

/** Turns projects on, as a staff Admin's switch in Settings does. */
export async function turnOnProjects(): Promise<void> {
  await saveSettings(db, { 'projects.enabled': true });
}

/**
 * A key no other test project has: a letter and six hexadecimal digits.
 *
 * @returns The key.
 */
export function uniqueKey(): string {
  return `T${randomUUID().slice(0, 6).toUpperCase()}`;
}

/**
 * Stores a project directly.
 *
 * @param values - What differs from an unarchived "Adiutor Tests Website" with a unique key.
 * @returns The project's row.
 */
export async function storeProject(values: Partial<typeof project.$inferInsert> = {}) {
  return firstRow(
    await db
      .insert(project)
      .values({ key: uniqueKey(), name: 'Adiutor Tests Website', ...values })
      .returning(),
    'the new project',
  );
}

/**
 * Makes someone one of a project's staff members directly.
 *
 * @param projectId - The project.
 * @param userId - The person.
 */
export async function storeProjectMember(projectId: string, userId: string): Promise<void> {
  await db.insert(projectMember).values({ projectId, userId });
}

/**
 * Gives a company access to a project directly.
 *
 * @param projectId - The project.
 * @param companyId - The company.
 * @param level - Its level there.
 */
export async function storeCompanyAccess(
  projectId: string,
  companyId: string,
  level: ProjectLevel,
): Promise<void> {
  await db.insert(projectCompany).values({ projectId, companyId, level });
}

/**
 * Someone on the staff, one of the project's members.
 *
 * @param projectId - The project.
 * @param role - Their staff role.
 * @returns The actor.
 */
export async function staffMemberOf(projectId: string, role: PlatformRole): Promise<Actor> {
  const actor = await staffActor(db, role);
  await storeProjectMember(projectId, actor.id);
  return actor;
}

/**
 * A company given access to a project, with someone at it.
 *
 * @param projectId - The project.
 * @param level - The company's level there.
 * @param role - The person's role at the company.
 * @returns The company's ID and the person.
 */
export async function companyPersonOf(
  projectId: string,
  level: ProjectLevel,
  role: CompanyRole,
): Promise<{ companyId: string; person: Actor }> {
  const found = await createCompany(db);
  await storeCompanyAccess(projectId, found.id, level);
  return { companyId: found.id, person: await memberActor(db, found.id, role) };
}

/**
 * Deactivates a company directly.
 *
 * @param companyId - The company.
 */
export async function deactivateCompany(companyId: string): Promise<void> {
  await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, companyId));
}

/**
 * An actor as they are while a staff member is signed in as them.
 *
 * @param actor - The user.
 * @param staff - The staff member signed in as them.
 * @returns The actor, signed in as.
 */
export function signedInAs(actor: Actor, staff: Actor): Actor {
  return {
    ...actor,
    signedInAs: {
      staffId: staff.id,
      staffName: staff.name,
      endsAt: new Date(Date.now() + 30 * 60_000),
      returnTo: '/dashboard',
      staffPermissions: [],
    },
  };
}
