/**
 * @file The test context shared by the integration tests of projects, and
 * the shared project helpers of `tests/integration/helpers` bound to its
 * database: turning projects on, storing projects, who's in them and their
 * milestones and labels directly (for tests about reading them), and
 * building the readers a project can have: the staff on it or not, and
 * people at companies with each level.
 */
import type { project, projectLabel, projectMilestone } from '@/db/schema';
import type { CompanyRole, PlatformRole } from '@/lib/authz/roles';
import type { ProjectLevel } from '@/lib/projects';

import {
  companyPersonOf as storeCompanyPerson,
  deactivateCompany as deactivate,
  saveSettings,
  setupTestContext,
  staffMemberOf as storeStaffMember,
  storeCompanyAccess as storeAccess,
  storeLabel as storeLabelIn,
  storeMilestone as storeMilestoneIn,
  storeProject as store,
  storeProjectMember as storeMember,
  uniqueProjectKey,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';

export { signedInAs } from '../../../tests/integration/helpers';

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
  return uniqueProjectKey();
}

/**
 * Stores a project directly.
 *
 * @param values - What differs from an unarchived "Adiutor Tests Website" with a unique key.
 * @returns The project's row.
 */
export async function storeProject(values: Partial<typeof project.$inferInsert> = {}) {
  return store(db, values);
}

/**
 * Stores a milestone of a project directly.
 *
 * @param projectId - The project.
 * @param values - What differs from an open "Launch" without a description or due date.
 * @returns The milestone's row.
 */
export async function storeMilestone(
  projectId: string,
  values: Partial<Omit<typeof projectMilestone.$inferInsert, 'projectId'>> = {},
) {
  return storeMilestoneIn(db, projectId, values);
}

/**
 * Stores a label of a project directly.
 *
 * @param projectId - The project.
 * @param values - What differs from a grey "Design" label in use, keyed `design`.
 * @returns The label's row.
 */
export async function storeLabel(
  projectId: string,
  values: Partial<Omit<typeof projectLabel.$inferInsert, 'projectId'>> = {},
) {
  return storeLabelIn(db, projectId, values);
}

/**
 * Makes someone one of a project's staff members directly.
 *
 * @param projectId - The project.
 * @param userId - The person.
 */
export async function storeProjectMember(projectId: string, userId: string): Promise<void> {
  await storeMember(db, projectId, userId);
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
  await storeAccess(db, projectId, companyId, level);
}

/**
 * Someone on the staff, one of the project's members.
 *
 * @param projectId - The project.
 * @param role - Their staff role.
 * @returns The actor.
 */
export async function staffMemberOf(projectId: string, role: PlatformRole): Promise<Actor> {
  return storeStaffMember(db, projectId, role);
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
  return storeCompanyPerson(db, projectId, level, role);
}

/**
 * Deactivates a company directly.
 *
 * @param companyId - The company.
 */
export async function deactivateCompany(companyId: string): Promise<void> {
  await deactivate(db, companyId);
}
