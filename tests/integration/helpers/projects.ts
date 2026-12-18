/**
 * @file Storing projects, who's in them, their milestones and labels, their
 * tasks and the people on those directly (decision 0088), for tests that are
 * about reading or changing them, and building the readers a project can
 * have: the staff on it, and people at companies with each level. Shared by
 * the tests of projects and of tasks.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import type { Database } from '@/db';
import {
  company,
  project,
  projectCompany,
  projectLabel,
  projectMember,
  projectMilestone,
  task,
  taskEntry,
  taskParticipant,
} from '@/db/schema';
import type { CompanyRole, PlatformRole } from '@/lib/authz/roles';
import { firstRow } from '@/lib/defined';
import type { ProjectLevel } from '@/lib/projects';
import type { TaskParticipantRole } from '@/lib/tasks';
import type { Actor } from '@/server/actor';

import { createCompany, memberActor, staffActor } from './people';
import { saveSettings } from './settings';

/**
 * Turns projects on, as a staff Admin's switch in Settings does.
 *
 * @param db - Test database.
 */
export async function turnOnProjects(db: Database): Promise<void> {
  await saveSettings(db, { 'projects.enabled': true });
}

/**
 * A key no other test project has: a letter and six hexadecimal digits.
 *
 * @returns The key.
 */
export function uniqueProjectKey(): string {
  return `T${randomUUID().slice(0, 6).toUpperCase()}`;
}

/**
 * Stores a project directly.
 *
 * @param db - Test database.
 * @param values - What differs from an unarchived "Adiutor Tests Website" with a unique key.
 * @returns The project's row.
 */
export async function storeProject(
  db: Database,
  values: Partial<typeof project.$inferInsert> = {},
): Promise<typeof project.$inferSelect> {
  return firstRow(
    await db
      .insert(project)
      .values({ key: uniqueProjectKey(), name: 'Adiutor Tests Website', ...values })
      .returning(),
    'the new project',
  );
}

/**
 * Makes someone one of a project's staff members directly.
 *
 * @param db - Test database.
 * @param projectId - The project.
 * @param userId - The person.
 */
export async function storeProjectMember(
  db: Database,
  projectId: string,
  userId: string,
): Promise<void> {
  await db.insert(projectMember).values({ projectId, userId });
}

/**
 * Gives a company access to a project directly.
 *
 * @param db - Test database.
 * @param projectId - The project.
 * @param companyId - The company.
 * @param level - Its level there.
 */
export async function storeCompanyAccess(
  db: Database,
  projectId: string,
  companyId: string,
  level: ProjectLevel,
): Promise<void> {
  await db.insert(projectCompany).values({ projectId, companyId, level });
}

/**
 * Someone on the staff, one of the project's members.
 *
 * @param db - Test database.
 * @param projectId - The project.
 * @param role - Their staff role.
 * @returns The actor.
 */
export async function staffMemberOf(
  db: Database,
  projectId: string,
  role: PlatformRole,
): Promise<Actor> {
  const actor = await staffActor(db, role);
  await storeProjectMember(db, projectId, actor.id);
  return actor;
}

/**
 * A company given access to a project, with someone at it.
 *
 * @param db - Test database.
 * @param projectId - The project.
 * @param level - The company's level there.
 * @param role - The person's role at the company.
 * @returns The company's ID and the person.
 */
export async function companyPersonOf(
  db: Database,
  projectId: string,
  level: ProjectLevel,
  role: CompanyRole,
): Promise<{ companyId: string; person: Actor }> {
  const found = await createCompany(db);
  await storeCompanyAccess(db, projectId, found.id, level);
  return { companyId: found.id, person: await memberActor(db, found.id, role) };
}

/**
 * Stores a milestone of a project directly.
 *
 * @param db - Test database.
 * @param projectId - The project.
 * @param values - What differs from an open "Launch" without a description or due date.
 * @returns The milestone's row.
 */
export async function storeMilestone(
  db: Database,
  projectId: string,
  values: Partial<Omit<typeof projectMilestone.$inferInsert, 'projectId'>> = {},
): Promise<typeof projectMilestone.$inferSelect> {
  return firstRow(
    await db
      .insert(projectMilestone)
      .values({ projectId, name: 'Launch', ...values })
      .returning(),
    'the new milestone',
  );
}

/**
 * Stores a label of a project directly.
 *
 * @param db - Test database.
 * @param projectId - The project.
 * @param values - What differs from a grey "Design" label in use, keyed `design`.
 * @returns The label's row.
 */
export async function storeLabel(
  db: Database,
  projectId: string,
  values: Partial<Omit<typeof projectLabel.$inferInsert, 'projectId'>> = {},
): Promise<typeof projectLabel.$inferSelect> {
  return firstRow(
    await db
      .insert(projectLabel)
      .values({ projectId, key: 'design', name: 'Design', ...values })
      .returning(),
    'the new label',
  );
}

/**
 * Deactivates a company directly.
 *
 * @param db - Test database.
 * @param companyId - The company.
 */
export async function deactivateCompany(db: Database, companyId: string): Promise<void> {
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

/** What a stored task may be given; everything else gets a default. */
export type TaskValues = Partial<Omit<typeof task.$inferInsert, 'projectId' | 'number'>>;

/**
 * Stores a task directly, as the project's next number, counting it on the
 * project as creating it would.
 *
 * @param db - Test database.
 * @param projectId - Its project.
 * @param values - What differs from a "Replace the hero image" task to do, of normal priority.
 * @returns The task's row.
 */
export async function storeTask(
  db: Database,
  projectId: string,
  values: TaskValues = {},
): Promise<typeof task.$inferSelect> {
  const { lastNumber } = firstRow(
    await db
      .select({ lastNumber: project.lastNumber })
      .from(project)
      .where(eq(project.id, projectId)),
    'the project',
  );
  await db
    .update(project)
    .set({ lastNumber: lastNumber + 1 })
    .where(eq(project.id, projectId));
  return firstRow(
    await db
      .insert(task)
      .values({ projectId, number: lastNumber + 1, title: 'Replace the hero image', ...values })
      .returning(),
    'the new task',
  );
}

/**
 * Stores an entry in a task's history directly: a comment unless `values`
 * says otherwise.
 *
 * @param db - Test database.
 * @param taskId - The task.
 * @param values - What differs from a comment "Looks good." by nobody.
 * @returns The entry's row.
 */
export async function storeTaskEntry(
  db: Database,
  taskId: string,
  values: Partial<Omit<typeof taskEntry.$inferInsert, 'taskId'>> = {},
): Promise<typeof taskEntry.$inferSelect> {
  return firstRow(
    await db
      .insert(taskEntry)
      .values({ taskId, kind: 'comment', body: 'Looks good.', ...values })
      .returning(),
    'the new entry',
  );
}

/**
 * Puts someone on a task directly, assigned or subscribed.
 *
 * @param db - Test database.
 * @param taskId - The task.
 * @param userId - The person.
 * @param role - What they're on it as.
 */
export async function storeTaskParticipant(
  db: Database,
  taskId: string,
  userId: string,
  role: TaskParticipantRole,
): Promise<void> {
  await db.insert(taskParticipant).values({ taskId, userId, role });
}
