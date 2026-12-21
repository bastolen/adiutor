/**
 * @file Creating and changing projects (decision 0088): staff Admins and
 * Managers (`projects:manage`) create a project with its key, rename it,
 * choose its lead, archive and restore it; its lead edits its description.
 * Each change is in the audit log, in the change's transaction. A key never
 * changes, and no project ever gets the prefix request numbers are shown
 * with, nor that prefix a project's key ({@link lockProjectKeys}). Each new
 * task takes the project's next number ({@link takeTaskNumber}).
 */
import { eq, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { membership, plannedDeletion, project, retiredProjectKey, user } from '@/db/schema';
import { mayLeadProject } from '@/lib/authz/projects';
import type { CompanyRole } from '@/lib/authz/roles';
import { WRITTEN_TEXT_FORMAT } from '@/lib/requests';
import {
  idSchema,
  projectDescriptionSchema,
  projectKeySchema,
  projectNameSchema,
} from '@/lib/validation';

import {
  assertNotSignedInAs,
  assertPermission,
  assertStillManages,
  getGlobalPermissions,
} from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, ServiceError } from '../errors';
import getRequestPrefix from '../people/request-prefix';
import withoutStaffPageLinks from '../staff-links';
import {
  assertMayChange,
  assertNotArchived,
  getProjectAccess,
  lockProjectForChange,
  projectReaderOf,
} from './access';
import { assertProjectsOn } from './setting';

/**
 * Makes the changes that choose a key or a prefix take turns, through a
 * transaction-scoped advisory lock: a new project's key and a new prefix for
 * request numbers are each checked against the other, so two such changes
 * at once can't end with a project's key as the prefix. A new project takes
 * it after the actor's user row; a new prefix takes it first, before the
 * settings rows the prefix is written to, and locks no user row.
 *
 * @param tx - The change's transaction.
 */
export async function lockProjectKeys(tx: DatabaseTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('project-key', 0))`);
}

/**
 * Whether a project has a key, or had it: archived ones count, and so do
 * those deleted for good (`retired_project_key`), since a key is never reused.
 *
 * @param db - The database, or the change's transaction.
 * @param key - The key, as stored (in capitals).
 * @returns Whether one has it, or had it.
 */
export async function projectHasKey(db: DatabaseOrTransaction, key: string): Promise<boolean> {
  const [found] = await db.select({ id: project.id }).from(project).where(eq(project.key, key));
  if (found) {
    return true;
  }
  const [retired] = await db
    .select({ id: retiredProjectKey.id })
    .from(retiredProjectKey)
    .where(eq(retiredProjectKey.key, key));
  return retired !== undefined;
}

/**
 * Checks that the actor may create projects and decide who's in them: a
 * staff Admin or Manager, not signed in as someone else.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `signed_in_as`, or `forbidden` without `projects:manage`.
 */
function assertManagesProjects(actor: Actor): void {
  assertNotSignedInAs(actor);
  assertPermission(getGlobalPermissions(actor), 'projects:manage');
}

/**
 * Creates a project with its name, its key and what it's about. Nobody is
 * in it yet but the staff who manage projects: its staff members, the
 * companies given access and its lead are added afterwards.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `projects:manage`.
 * @param input - The form's fields.
 * @param input.name - Its name.
 * @param input.key - Its key, in any case (saved in capitals).
 * @param input.description - What it's about, in Markdown; may be empty.
 * @returns The new project's key.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` while projects are off, `invalid`
 *   when another project has the key (`errors.projects.keyTaken`) or request numbers start with it
 *   (`errors.projects.keyIsPrefix`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function createProject(
  ctx: ServiceContext,
  actor: Actor,
  input: { name: string; key: string; description: string },
): Promise<{ key: string }> {
  assertManagesProjects(actor);
  const name = projectNameSchema.parse(input.name);
  const key = projectKeySchema.parse(input.key);
  // Companies read it, so links to the staff's pages are kept as their text only.
  const description = withoutStaffPageLinks(
    projectDescriptionSchema.parse(input.description),
    ctx.baseUrl,
  );
  await assertProjectsOn(ctx.db);
  try {
    return await ctx.db.transaction(async (tx) => {
      await assertStillManages(tx, actor, null, 'projects:manage');
      await lockProjectKeys(tx);
      await assertProjectsOn(tx);
      if ((await getRequestPrefix(tx)) === key) {
        throw new ServiceError('invalid', 'errors.projects.keyIsPrefix');
      }
      if (await projectHasKey(tx, key)) {
        throw new ServiceError('invalid', 'errors.projects.keyTaken');
      }
      await tx.insert(project).values({
        key,
        name,
        description,
        descriptionFormat: WRITTEN_TEXT_FORMAT,
        createdBy: actor.id,
      });
      await recordEvent(
        ctx,
        { action: 'project_created', actorUserId: actor.id, details: { project: key, name } },
        tx,
      );
      return { key };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'project_key_idx')) {
      throw new ServiceError('invalid', 'errors.projects.keyTaken');
    }
    throw error;
  }
}

/**
 * Renames a project. Its key stays.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key and its new name.
 * @param input.project - The project's key.
 * @param input.name - Its new name.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived.
 * @throws {ZodError} When the name isn't valid.
 */
export async function renameProject(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; name: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  const name = projectNameSchema.parse(input.name);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage');
    assertNotArchived(locked.project);
    const from = locked.project.name;
    if (from === name) {
      return { changed: false };
    }
    await tx
      .update(project)
      .set({ name, updatedAt: sql`now()` })
      .where(eq(project.id, locked.project.id));
    await recordEvent(
      ctx,
      {
        action: 'project_changed',
        actorUserId: actor.id,
        details: { project: locked.project.key, from: { name: from }, to: { name } },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Changes what a project is about: for its lead and the staff who manage
 * projects. The description itself isn't kept in the audit log, only that it
 * changed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and its new description.
 * @param input.project - The project's key.
 * @param input.description - What it's about, in Markdown; may be empty.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived.
 * @throws {ZodError} When the description isn't valid.
 */
export async function describeProject(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; description: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:edit');
  // Companies read it, so links to the staff's pages are kept as their text only.
  const description = withoutStaffPageLinks(
    projectDescriptionSchema.parse(input.description),
    ctx.baseUrl,
  );
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:edit', {
      throughCompanies: true,
    });
    if (
      locked.project.description === description &&
      locked.project.descriptionFormat === WRITTEN_TEXT_FORMAT
    ) {
      return { changed: false };
    }
    await tx
      .update(project)
      .set({ description, descriptionFormat: WRITTEN_TEXT_FORMAT, updatedAt: sql`now()` })
      .where(eq(project.id, locked.project.id));
    await recordEvent(
      ctx,
      {
        action: 'project_changed',
        actorUserId: actor.id,
        details: { project: locked.project.key, description: true },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Reads someone's name and their roles at companies, to tell whether they
 * may lead a project.
 *
 * @param db - The database, or the change's transaction.
 * @param userId - The person.
 * @returns Their name and role per company ID, or `null` when they're gone.
 */
async function personFacts(
  db: DatabaseOrTransaction,
  userId: string,
): Promise<{ name: string; memberships: Record<string, CompanyRole> } | null> {
  const [found] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
  if (!found) {
    return null;
  }
  const rows = await db
    .select({ companyId: membership.companyId, role: membership.role })
    .from(membership)
    .where(eq(membership.userId, userId));
  return {
    name: found.name,
    memberships: Object.fromEntries(rows.map(({ companyId, role }) => [companyId, role])),
  };
}

/**
 * Reads a lead's name for the audit log, while their account exists.
 *
 * @param db - The database, or the change's transaction.
 * @param userId - The lead, or `null` for none.
 * @returns Their name, or `null`.
 */
async function leadName(db: DatabaseOrTransaction, userId: string | null): Promise<string | null> {
  if (userId === null) {
    return null;
  }
  const [found] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
  return found?.name ?? null;
}

/**
 * Chooses a project's lead, or leaves it without one. The lead must work on
 * the project now: one of its staff members who works on tasks, or an Admin
 * or Client at a company with Work access (`mayLeadProject`). They count as
 * its lead only while that holds, so nothing has to change when it stops.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key and the lead's user ID, or `''` for none.
 * @param input.project - The project's key.
 * @param input.lead - The lead's user ID, or `''` for none.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived or
 *   when they don't work on it (`errors.projects.leadDoesNotWork`).
 */
export async function setProjectLead(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; lead: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  let leadId: string | null = null;
  if (input.lead !== '') {
    const parsed = idSchema.safeParse(input.lead);
    if (!parsed.success) {
      throw new ServiceError('invalid', 'errors.projects.leadDoesNotWork');
    }
    leadId = parsed.data;
  }
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage', {
      alsoLock: leadId === null ? [] : [leadId],
    });
    assertNotArchived(locked.project);
    const from = locked.project.leadId;
    if (from === leadId) {
      return { changed: false };
    }
    let toName: string | null = null;
    if (leadId !== null) {
      // Their user row is locked; their memberships are read. A membership change after this only
      // makes them stop counting as the lead, which is worked out whenever the project is read.
      const lockedLead = locked.users.get(leadId);
      const facts = await personFacts(tx, leadId);
      if (!lockedLead || lockedLead.deactivatedAt !== null || !facts) {
        throw new ServiceError('invalid', 'errors.projects.leadDoesNotWork');
      }
      const reader = await projectReaderOf(tx, locked.project, {
        id: leadId,
        platformRole: lockedLead.platformRole,
        memberships: facts.memberships,
      });
      if (!mayLeadProject(reader)) {
        throw new ServiceError('invalid', 'errors.projects.leadDoesNotWork');
      }
      toName = facts.name;
    }
    await tx
      .update(project)
      .set({ leadId, updatedAt: sql`now()` })
      .where(eq(project.id, locked.project.id));
    await recordEvent(
      ctx,
      {
        action: 'project_lead_changed',
        actorUserId: actor.id,
        targetUserId: leadId,
        details: {
          project: locked.project.key,
          from: { lead: await leadName(tx, from) },
          to: { lead: toName },
        },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Archives or restores a project: archived, it's only read, by everyone who
 * may see it, until it's restored.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param keyRef - The project's key.
 * @param archived - Whether it's to be archived (or restored).
 * @returns Whether it changed (it may have been so already), and its name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` when it's to be
 *   restored while its deletion is planned (`errors.deletion.restorePlanned`).
 */
async function setArchived(
  ctx: ServiceContext,
  actor: Actor,
  keyRef: string,
  archived: boolean,
): Promise<{ changed: boolean; name: string }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, keyRef);
  assertMayChange(actor, access, 'project:manage');
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage');
    const { key, name } = locked.project;
    if ((locked.project.archivedAt !== null) === archived) {
      return { changed: false, name };
    }
    if (!archived) {
      const [planned] = await tx
        .select({ id: plannedDeletion.id })
        .from(plannedDeletion)
        .where(eq(plannedDeletion.projectId, locked.project.id));
      if (planned) {
        throw new ServiceError('invalid', 'errors.deletion.restorePlanned');
      }
    }
    await tx
      .update(project)
      .set({ archivedAt: archived ? sql`now()` : null, archivedBy: archived ? actor.id : null })
      .where(eq(project.id, locked.project.id));
    await recordEvent(
      ctx,
      {
        action: archived ? 'project_archived' : 'project_restored',
        actorUserId: actor.id,
        details: { project: key, name },
      },
      tx,
    );
    return { changed: true, name };
  });
}

/**
 * Archives a project: it's only read until it's restored, and leaves the
 * list of projects for the archived ones.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key.
 * @param input.project - The project's key.
 * @returns Whether it changed (it may have been archived already), and its name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`.
 */
export async function archiveProject(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.project, true);
}

/**
 * Restores an archived project, so it's worked on again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key.
 * @param input.project - The project's key.
 * @returns Whether it changed (it may not have been archived), and its name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`.
 */
export async function restoreProject(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input.project, false);
}

/**
 * Gives a project's next task its number (decision 0088): the last number the
 * project gave, plus one, counted at once, so no two of its tasks ever share
 * a number and none is given twice, also once a task is gone. Only inside a
 * transaction that locked the project's row with {@link lockProjectForChange}
 * as it is by default (`FOR NO KEY UPDATE`), so two new tasks take turns.
 *
 * @param tx - The transaction that creates the task.
 * @param projectId - The project, as locked.
 * @returns The task's number in the project, from 1, and the moment it was taken, which the task
 *   is created and last active at.
 */
export async function takeTaskNumber(
  tx: DatabaseTransaction,
  projectId: string,
): Promise<{ number: number; takenAt: Date }> {
  const [counted] = await tx
    .update(project)
    .set({ lastNumber: sql`${project.lastNumber} + 1` })
    .where(eq(project.id, projectId))
    .returning({
      number: project.lastNumber,
      takenAt: sql`clock_timestamp()`.mapWith(project.createdAt),
    });
  if (!counted) {
    throw notFoundError();
  }
  return counted;
}
