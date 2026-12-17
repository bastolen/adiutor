/**
 * @file Who's in a project (decision 0088): its staff members, and the
 * companies given access with their level. Staff Admins and Managers
 * (`project:manage`) add and remove them; each change is in the audit log,
 * in the change's transaction, which locks the project first so changes to
 * who's in it take turns. Nothing is stored for a company's people: everyone
 * at the company reads the project, at the company's level, while the
 * company is active and they're at it.
 *
 * A change that can take someone's place on the project's tasks away (a
 * staff member removed, a company's access removed or its level changed)
 * ends by handing who it was about to the service context's
 * `afterProjectPeopleChange`, which takes them off the tasks where they no
 * longer count, in the change's transaction: the tasks import this module,
 * so it can't import them. Choosing another lead changes nobody's place.
 */
import { and, asc, eq, isNull, notExists, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { company, projectCompany, projectMember, user } from '@/db/schema';
import { mayBeProjectMember } from '@/lib/authz/projects';
import { idSchema, projectLevelSchema } from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import {
  companyDeactivatedError,
  forbiddenError,
  isUniqueViolation,
  notFoundError,
  ServiceError,
} from '../errors';
import {
  assertMayChange,
  assertNotArchived,
  getProjectAccess,
  lockProjectForChange,
} from './access';

/**
 * Reads an ID a form sent.
 *
 * @param value - The ID, as sent.
 * @returns The ID.
 * @throws {ServiceError} `not_found` when it can't be one: it names nobody.
 */
function parseRef(value: string): string {
  const parsed = idSchema.safeParse(value);
  if (!parsed.success) {
    throw notFoundError();
  }
  return parsed.data;
}

/**
 * Adds someone on the staff to a project's members: they see it and work on
 * it by their staff role.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key and the person's user ID.
 * @param input.project - The project's key.
 * @param input.user - The person's user ID.
 * @returns Whether anything changed (they may have been a member already).
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived or
 *   when the person isn't on the staff (`errors.projects.notStaff`).
 */
export async function addProjectMember(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; user: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  const userId = parseRef(input.user);
  return ctx.db.transaction(async (tx) => {
    // The person's row is locked with the actor's, so a role change or deactivation takes turns.
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage', {
      alsoLock: [userId],
    });
    assertNotArchived(locked.project);
    const person = locked.users.get(userId);
    if (!person || person.deactivatedAt !== null || !mayBeProjectMember(person.platformRole)) {
      throw new ServiceError('invalid', 'errors.projects.notStaff');
    }
    const added = await tx
      .insert(projectMember)
      .values({ projectId: locked.project.id, userId, addedBy: actor.id })
      .onConflictDoNothing()
      .returning({ id: projectMember.id });
    if (added.length === 0) {
      return { changed: false };
    }
    const [named] = await tx.select({ name: user.name }).from(user).where(eq(user.id, userId));
    await recordEvent(
      ctx,
      {
        action: 'project_member_added',
        actorUserId: actor.id,
        targetUserId: userId,
        details: { project: locked.project.key, name: named?.name ?? null },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Removes one of a project's staff members: they no longer see it, unless
 * they manage projects or a company of theirs has access, and they're taken
 * off its tasks where they no longer count (`afterProjectPeopleChange`).
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key and the person's user ID.
 * @param input.project - The project's key.
 * @param input.user - The person's user ID.
 * @returns Whether anything changed (they may have been removed already).
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived.
 */
export async function removeProjectMember(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; user: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  const userId = parseRef(input.user);
  return ctx.db.transaction(async (tx) => {
    // The person's row is locked with the actor's, before the project's, as the audit event's
    // reference to them would otherwise take a lock on it after the project's (see "Lock order").
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage', {
      alsoLock: [userId],
    });
    assertNotArchived(locked.project);
    const removed = await tx
      .delete(projectMember)
      .where(and(eq(projectMember.projectId, locked.project.id), eq(projectMember.userId, userId)))
      .returning({ id: projectMember.id });
    if (removed.length === 0) {
      return { changed: false };
    }
    // Off the project's tasks where they no longer count (another way in may keep them on).
    await ctx.afterProjectPeopleChange?.(tx, { projectId: locked.project.id, userId });
    const [named] = await tx.select({ name: user.name }).from(user).where(eq(user.id, userId));
    await recordEvent(
      ctx,
      {
        action: 'project_member_removed',
        actorUserId: actor.id,
        targetUserId: userId,
        details: { project: locked.project.key, name: named?.name ?? null },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Gives a company access to a project, with its level: everyone at the
 * company reads the project from then on, and works on it as the level and
 * their company role allow.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key, the company's ID and its level.
 * @param input.project - The project's key.
 * @param input.company - The company's ID.
 * @param input.level - Its level (`PROJECT_LEVELS`).
 * @returns The company's name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` (also for an unknown company),
 *   `invalid` while it's archived, when the company is deactivated or has access already
 *   (`errors.projects.hasAccess`).
 * @throws {ZodError} When the level isn't one.
 */
export async function giveCompanyAccess(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; company: string; level: string },
): Promise<{ name: string }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  const companyId = parseRef(input.company);
  const level = projectLevelSchema.parse(input.level);
  try {
    return await ctx.db.transaction(async (tx) => {
      const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage');
      assertNotArchived(locked.project);
      // Read, not locked: company rows come first in the lock order.
      const [found] = await tx
        .select({ name: company.name, deactivatedAt: company.deactivatedAt })
        .from(company)
        .where(eq(company.id, companyId));
      if (!found) {
        throw notFoundError();
      }
      if (found.deactivatedAt !== null) {
        throw companyDeactivatedError();
      }
      await tx
        .insert(projectCompany)
        .values({ projectId: locked.project.id, companyId, level, addedBy: actor.id });
      await recordEvent(
        ctx,
        {
          action: 'project_company_added',
          actorUserId: actor.id,
          companyId,
          details: { project: locked.project.key, company: found.name, level },
        },
        tx,
      );
      return { name: found.name };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'project_company_project_company_idx')) {
      throw new ServiceError('invalid', 'errors.projects.hasAccess');
    }
    throw error;
  }
}

/**
 * Changes what a company may do in a project. At Follow its people are
 * taken off the tasks they were assigned to, and stay subscribed
 * (`afterProjectPeopleChange`).
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key, the company's ID and its new level.
 * @param input.project - The project's key.
 * @param input.company - The company's ID.
 * @param input.level - Its new level (`PROJECT_LEVELS`).
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived or
 *   when the company no longer has access (`errors.projects.noAccess`).
 * @throws {ZodError} When the level isn't one.
 */
export async function changeCompanyLevel(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; company: string; level: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  const companyId = parseRef(input.company);
  const level = projectLevelSchema.parse(input.level);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage');
    assertNotArchived(locked.project);
    const [found] = await tx
      .select({ id: projectCompany.id, level: projectCompany.level, name: company.name })
      .from(projectCompany)
      .innerJoin(company, eq(company.id, projectCompany.companyId))
      .where(
        and(
          eq(projectCompany.projectId, locked.project.id),
          eq(projectCompany.companyId, companyId),
        ),
      );
    if (!found) {
      throw new ServiceError('invalid', 'errors.projects.noAccess');
    }
    if (found.level === level) {
      return { changed: false };
    }
    await tx
      .update(projectCompany)
      .set({ level, updatedAt: sql`now()` })
      .where(eq(projectCompany.id, found.id));
    // At Follow its people no longer work on the project: off the tasks they were assigned to.
    await ctx.afterProjectPeopleChange?.(tx, { projectId: locked.project.id, companyId });
    await recordEvent(
      ctx,
      {
        action: 'project_company_changed',
        actorUserId: actor.id,
        companyId,
        details: {
          project: locked.project.key,
          company: found.name,
          from: { level: found.level },
          to: { level },
        },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Takes a company's access to a project away: its people no longer see the
 * project, unless they're in it another way, and they're taken off its tasks
 * where they no longer count (`afterProjectPeopleChange`).
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param input - The project's key and the company's ID.
 * @param input.project - The project's key.
 * @param input.company - The company's ID.
 * @returns Whether anything changed (it may have been taken away already), and the company's
 *   name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived.
 */
export async function removeCompanyAccess(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; company: string },
): Promise<{ changed: boolean; name: string | null }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:manage');
  const companyId = parseRef(input.company);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:manage');
    assertNotArchived(locked.project);
    const removed = await tx
      .delete(projectCompany)
      .where(
        and(
          eq(projectCompany.projectId, locked.project.id),
          eq(projectCompany.companyId, companyId),
        ),
      )
      .returning({ level: projectCompany.level });
    const [named] = await tx
      .select({ name: company.name })
      .from(company)
      .where(eq(company.id, companyId));
    const name = named?.name ?? null;
    if (removed.length === 0) {
      return { changed: false, name };
    }
    // Its people are taken off the project's tasks, unless they're in it another way.
    await ctx.afterProjectPeopleChange?.(tx, { projectId: locked.project.id, companyId });
    await recordEvent(
      ctx,
      {
        action: 'project_company_removed',
        actorUserId: actor.id,
        companyId,
        details: { project: locked.project.key, company: name },
      },
      tx,
    );
    return { changed: true, name };
  });
}

/**
 * Ends every project membership of someone taken off the staff, in the
 * transaction that takes them off (decision 0088): being a member counts only
 * while they're on the staff, and coming back must not give them their
 * projects again without someone adding them. Their own row is locked
 * already, so this takes no lock out of order: it locks only their
 * `project_member` rows, never a project's.
 *
 * @param tx - The transaction that takes them off the staff.
 * @param userId - The person.
 */
export async function endProjectMemberships(
  tx: DatabaseTransaction,
  userId: string,
): Promise<void> {
  await tx.delete(projectMember).where(eq(projectMember.userId, userId));
}

/** Someone on the staff who could be added to a project's members. */
export interface MemberChoice {
  /** Their user ID. */
  id: string;
  /** Their name. */
  name: string;
  /** Their email address, to tell people with one name apart (the staff who manage see it). */
  email: string;
}

/** A company that could be given access to a project. */
export interface CompanyChoice {
  /** Its ID. */
  id: string;
  /** Its name. */
  name: string;
}

/** Who can still be brought into a project, for the pickers of its settings. */
export interface ProjectChoices {
  /** The active staff who aren't members yet, by name. */
  members: MemberChoice[];
  /** The active companies without access yet, by name. */
  companies: CompanyChoice[];
}

/**
 * Lists who can still be brought into a project: the active staff who
 * aren't members yet and the active companies without access, each by name.
 * For the staff who manage it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:manage` there.
 * @param keyRef - The project's key.
 * @returns The choices.
 * @throws {ServiceError} `forbidden`, `not_found`.
 */
export async function listProjectChoices(
  ctx: ServiceContext,
  actor: Actor,
  keyRef: string,
): Promise<ProjectChoices> {
  const access = await getProjectAccess(ctx.db, actor, keyRef);
  if (!access.permissions.has('project:manage')) {
    throw forbiddenError();
  }
  const projectId = access.project.id;
  const [members, companies] = await Promise.all([
    ctx.db
      .select({ id: user.id, name: user.name, email: user.email })
      .from(user)
      .where(
        and(
          sql`${user.platformRole} is not null`,
          isNull(user.deactivatedAt),
          notExists(
            ctx.db
              .select({ id: projectMember.id })
              .from(projectMember)
              .where(
                and(eq(projectMember.projectId, projectId), eq(projectMember.userId, user.id)),
              ),
          ),
        ),
      )
      .orderBy(sql`lower(${user.name})`, asc(user.id)),
    ctx.db
      .select({ id: company.id, name: company.name })
      .from(company)
      .where(
        and(
          isNull(company.deactivatedAt),
          notExists(
            ctx.db
              .select({ id: projectCompany.id })
              .from(projectCompany)
              .where(
                and(
                  eq(projectCompany.projectId, projectId),
                  eq(projectCompany.companyId, company.id),
                ),
              ),
          ),
        ),
      )
      .orderBy(sql`lower(${company.name})`, asc(company.id)),
  ]);
  return { members, companies };
}
