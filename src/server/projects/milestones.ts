/**
 * @file A project's milestones (decision 0088): the points its tasks work
 * towards, each with a name, a line about it and the day it's due. Whoever
 * edits the project (`project:edit`: the staff who manage projects, and its
 * lead while they work on it) adds, changes, closes and reopens them, and
 * everyone who reads the project reads them; nothing about a milestone is
 * the staff's alone. A milestone is never deleted: closed, it keeps its
 * tasks and the history that names it, and it can be reopened.
 *
 * Each change locks the project's row first (`lockProjectForChange`), so a
 * project's milestone changes take turns and the open ones are counted
 * under that lock ({@link MAX_PROJECT_MILESTONES}), and is in the audit log,
 * in its transaction. Which milestone a task is in is task work, never
 * changed here.
 */
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { projectMilestone } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_PROJECT_MILESTONES } from '@/lib/input-rules';
import {
  idSchema,
  milestoneDescriptionSchema,
  milestoneNameSchema,
  taskDueSchema,
} from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { notFoundError, ServiceError } from '../errors';
import {
  assertMayChange,
  assertNotArchived,
  getProjectAccess,
  type LockedProject,
  lockProjectForChange,
} from './access';

/** A project's milestone, as everyone who reads the project sees it. */
export interface MilestoneView {
  /** Its ID, which a change names it by. */
  id: string;
  /** Its name. */
  name: string;
  /** What it's about, one line; empty for none. */
  description: string;
  /** The day it's due (`YYYY-MM-DD`), or `null` for none. */
  dueOn: string | null;
  /** When it was closed, or `null` while it's open. */
  closedAt: Date | null;
}

/** What whoever edits a project fills in for a milestone. */
interface MilestoneInput {
  /** Its name. */
  name: string;
  /** What it's about, one line; may be empty. */
  description: string;
  /** The day it's due, as the date field sends it: `YYYY-MM-DD`, or empty for none. */
  due: string;
}

/** A milestone's values, cleaned, as they're stored. */
interface MilestoneValues {
  /** Its name. */
  name: string;
  /** What it's about; empty for none. */
  description: string;
  /** The day it's due, or `null` for none. */
  dueOn: string | null;
}

/** The columns a milestone is read with. */
const MILESTONE_COLUMNS = {
  id: projectMilestone.id,
  name: projectMilestone.name,
  description: projectMilestone.description,
  dueOn: projectMilestone.dueOn,
  closedAt: projectMilestone.closedAt,
};

/**
 * Lists a project's milestones for everyone who reads it: the open ones
 * first, then the closed ones, each by the day it's due (those without one
 * last), then by name.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:view` there.
 * @param projectKey - The project's key, as its address names it.
 * @returns Its milestones.
 * @throws {ServiceError} `not_found` when the project doesn't exist, isn't visible, or projects
 *   are off.
 */
export async function listProjectMilestones(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
): Promise<MilestoneView[]> {
  const access = await getProjectAccess(ctx.db, actor, projectKey);
  return ctx.db
    .select(MILESTONE_COLUMNS)
    .from(projectMilestone)
    .where(eq(projectMilestone.projectId, access.project.id))
    .orderBy(
      sql`${projectMilestone.closedAt} is not null`,
      sql`${projectMilestone.dueOn} asc nulls last`,
      sql`lower(${projectMilestone.name})`,
      asc(projectMilestone.id),
    );
}

/**
 * Validates what was filled in for a milestone.
 *
 * @param input - The form's fields.
 * @returns The cleaned values.
 * @throws {ZodError} When a field isn't valid.
 */
function parseMilestoneInput(input: MilestoneInput): MilestoneValues {
  return {
    name: milestoneNameSchema.parse(input.name),
    description: milestoneDescriptionSchema.parse(input.description),
    // A milestone's day follows a task's due date's rules: a day that exists, from 2000 to 2099.
    dueOn: taskDueSchema.parse(input.due),
  };
}

/**
 * Checks that the actor may change a project's milestones as the request
 * loaded the project: not signed in as someone, and `project:edit` there.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param projectKey - The project's key.
 * @returns The project's ID.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived.
 */
async function projectToChange(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
): Promise<string> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, projectKey);
  assertMayChange(actor, access, 'project:edit');
  return access.project.id;
}

/**
 * Locks the project for a change to its milestones and checks the actor's
 * rights again on the locked rows: the lead may edit through a company's
 * access, so their memberships are locked too.
 *
 * @param tx - The change's transaction.
 * @param actor - The acting user.
 * @param projectId - The project.
 * @returns The locked project.
 * @throws {ServiceError} `forbidden`, `not_found`, `invalid` (`errors.projects.archived`).
 */
async function lockForMilestones(
  tx: DatabaseTransaction,
  actor: Actor,
  projectId: string,
): Promise<LockedProject> {
  const locked = await lockProjectForChange(tx, actor, projectId, 'project:edit', {
    throughCompanies: true,
  });
  assertNotArchived(locked.project);
  return locked;
}

/**
 * Finds one of a locked project's milestones.
 *
 * @param tx - The change's transaction, which locked the project.
 * @param projectId - The project.
 * @param milestoneRef - The milestone's ID, as the form sent it.
 * @returns The milestone.
 * @throws {ServiceError} `not_found` when the project has no such milestone.
 */
async function findMilestone(
  tx: DatabaseTransaction,
  projectId: string,
  milestoneRef: string,
): Promise<MilestoneView> {
  const parsed = idSchema.safeParse(milestoneRef);
  if (!parsed.success) {
    throw notFoundError();
  }
  const [found] = await tx
    .select(MILESTONE_COLUMNS)
    .from(projectMilestone)
    .where(and(eq(projectMilestone.id, parsed.data), eq(projectMilestone.projectId, projectId)));
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Refuses another open milestone when the project has as many as it may:
 * counted while the project is locked, so two changes at once can't both
 * take the last place.
 *
 * @param tx - The change's transaction, which locked the project.
 * @param projectId - The project.
 * @throws {ServiceError} `invalid` (`errors.projects.milestones.tooMany`).
 */
async function assertRoomForOpenMilestone(
  tx: DatabaseTransaction,
  projectId: string,
): Promise<void> {
  const [counted] = await tx
    .select({ open: count() })
    .from(projectMilestone)
    .where(and(eq(projectMilestone.projectId, projectId), isNull(projectMilestone.closedAt)));
  if ((counted?.open ?? 0) >= MAX_PROJECT_MILESTONES) {
    throw new ServiceError('invalid', 'errors.projects.milestones.tooMany', {
      maximum: MAX_PROJECT_MILESTONES,
    });
  }
}

/**
 * Adds a milestone to a project, open.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key, and the milestone's name, description and due date.
 * @param input.project - The project's key.
 * @returns The new milestone's ID.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived or
 *   when it has {@link MAX_PROJECT_MILESTONES} open already (`errors.projects.milestones.tooMany`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function addProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: MilestoneInput & { project: string },
): Promise<{ id: string }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  const values = parseMilestoneInput(input);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockForMilestones(tx, actor, projectId);
    await assertRoomForOpenMilestone(tx, projectId);
    const added = firstRow(
      await tx
        .insert(projectMilestone)
        .values({ projectId, ...values, createdBy: actor.id })
        .returning({ id: projectMilestone.id }),
      'the new milestone',
    );
    await recordEvent(
      ctx,
      {
        action: 'project_milestone_added',
        actorUserId: actor.id,
        details: {
          project: locked.project.key,
          milestone: added.id,
          name: values.name,
          due: values.dueOn,
        },
      },
      tx,
    );
    return { id: added.id };
  });
}

/**
 * Changes a milestone's name, description and due date, open or closed. The
 * audit log keeps its name and due date from and to, and only that its
 * description changed.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key, the milestone's ID, and its new name, description and due date.
 * @param input.project - The project's key.
 * @param input.milestone - The milestone's ID.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found` (also for a milestone of another
 *   project), `invalid` while it's archived.
 * @throws {ZodError} When a field isn't valid.
 */
export async function changeProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: MilestoneInput & { project: string; milestone: string },
): Promise<{ changed: boolean }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  const to = parseMilestoneInput(input);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockForMilestones(tx, actor, projectId);
    const found = await findMilestone(tx, projectId, input.milestone);
    const describedAnew = found.description !== to.description;
    if (found.name === to.name && found.dueOn === to.dueOn && !describedAnew) {
      return { changed: false };
    }
    await tx
      .update(projectMilestone)
      .set({ ...to, updatedAt: sql`now()` })
      .where(eq(projectMilestone.id, found.id));
    await recordEvent(
      ctx,
      {
        action: 'project_milestone_changed',
        actorUserId: actor.id,
        details: {
          project: locked.project.key,
          milestone: found.id,
          from: { name: found.name, due: found.dueOn },
          to: { name: to.name, due: to.dueOn },
          ...(describedAnew ? { description: true } : {}),
        },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Closes or reopens a milestone. Reopening one counts it among the open
 * ones again, so it's refused when the project has as many open as it may.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and the milestone's ID.
 * @param input.project - The project's key.
 * @param input.milestone - The milestone's ID.
 * @param closed - Whether it's to be closed (or reopened).
 * @returns Whether it changed (it may have been so already), and its name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived or
 *   when reopening it would make too many open (`errors.projects.milestones.tooMany`).
 */
async function setClosed(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; milestone: string },
  closed: boolean,
): Promise<{ changed: boolean; name: string }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockForMilestones(tx, actor, projectId);
    const found = await findMilestone(tx, projectId, input.milestone);
    if ((found.closedAt !== null) === closed) {
      return { changed: false, name: found.name };
    }
    if (!closed) {
      await assertRoomForOpenMilestone(tx, projectId);
    }
    await tx
      .update(projectMilestone)
      .set({ closedAt: closed ? sql`now()` : null, updatedAt: sql`now()` })
      .where(eq(projectMilestone.id, found.id));
    await recordEvent(
      ctx,
      {
        action: closed ? 'project_milestone_closed' : 'project_milestone_reopened',
        actorUserId: actor.id,
        details: { project: locked.project.key, milestone: found.id, name: found.name },
      },
      tx,
    );
    return { changed: true, name: found.name };
  });
}

/**
 * Closes a milestone: its tasks keep it, and so does their history.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and the milestone's ID.
 * @param input.project - The project's key.
 * @param input.milestone - The milestone's ID.
 * @returns Whether it changed (it may have been closed already), and its name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived.
 */
export async function closeProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; milestone: string },
): Promise<{ changed: boolean; name: string }> {
  return setClosed(ctx, actor, input, true);
}

/**
 * Reopens a closed milestone.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and the milestone's ID.
 * @param input.project - The project's key.
 * @param input.milestone - The milestone's ID.
 * @returns Whether it changed (it may have been open), and its name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `invalid` while it's archived or
 *   when the project has {@link MAX_PROJECT_MILESTONES} open already
 *   (`errors.projects.milestones.tooMany`).
 */
export async function reopenProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; milestone: string },
): Promise<{ changed: boolean; name: string }> {
  return setClosed(ctx, actor, input, false);
}
