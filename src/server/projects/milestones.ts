/**
 * @file A project's milestones (decision 0088): the points its tasks work
 * towards, each with a name, a line about it and the day it's due. Whoever
 * edits the project (`project:edit`: the staff who manage projects, and its
 * lead while they work on it) adds, changes, closes and reopens them, and
 * everyone who reads the project reads them; nothing about a milestone is
 * the staff's alone. A milestone is never deleted: closed, it keeps its
 * tasks and the history that names it, and it can be reopened.
 *
 * Each change counts against the person's limit
 * (`RATE_LIMITS.projectContentChangesPerUser`), then locks the project's row
 * (`lockProjectForChange`), so a project's milestone changes take turns and
 * the open ones ({@link MAX_PROJECT_MILESTONES}) and, for a new one, all of
 * them ({@link MAX_PROJECT_MILESTONES_IN_ALL}) are counted under that lock,
 * and is in the audit log, in its transaction. Which milestone a task is in
 * is task work, never changed here: the tasks module only reads a project's
 * milestones through
 * {@link findProjectMilestone}, {@link milestonesByIds} and
 * {@link milestonesToChoose}, under its change's hold on the project's row
 * (`FOR SHARE`), so a milestone closed at the same moment takes turns with
 * putting a task in it, and through {@link milestonesForOverview} for the
 * project's overview, which counts each one's tasks.
 */
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';

import type { Database, DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { projectMilestone } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_PROJECT_MILESTONES, MAX_PROJECT_MILESTONES_IN_ALL } from '@/lib/input-rules';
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
import assertProjectContentChangeLimit from './content-limit';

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
 * The order milestones are listed in: the open ones first, then the closed
 * ones, each by the day it's due (those without one last), then by name.
 */
const MILESTONE_ORDER = [
  sql`${projectMilestone.closedAt} is not null`,
  sql`${projectMilestone.dueOn} asc nulls last`,
  sql`lower(${projectMilestone.name})`,
  asc(projectMilestone.id),
];

/**
 * A milestone as a project's tasks name it (`src/server/tasks/`): what a
 * task's page, its history and the lists show of it, and the project it's
 * of, which the tasks module checks against the task's own.
 */
export interface MilestoneSummary {
  /** Its ID, which a task's row names it by. */
  id: string;
  /** Its project. */
  projectId: string;
  /** Its name. */
  name: string;
  /** The day it's due (`YYYY-MM-DD`), or `null` for none. */
  dueOn: string | null;
  /** Whether it's closed: no task is put in it any more, and those in it stay. */
  closed: boolean;
}

/** The columns a {@link MilestoneSummary} is read with. */
const SUMMARY_COLUMNS = {
  id: projectMilestone.id,
  projectId: projectMilestone.projectId,
  name: projectMilestone.name,
  dueOn: projectMilestone.dueOn,
  closedAt: projectMilestone.closedAt,
};

/**
 * Turns a milestone's row into what a task names of it.
 *
 * @param row - The row, as {@link SUMMARY_COLUMNS} read it.
 * @param row.closedAt - When it was closed, if it was.
 * @returns The milestone.
 */
function summaryOf({
  closedAt,
  ...row
}: Omit<MilestoneSummary, 'closed'> & { closedAt: Date | null }): MilestoneSummary {
  return { ...row, closed: closedAt !== null };
}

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
    .orderBy(...MILESTONE_ORDER);
}

/**
 * Finds one of a project's milestones for a task: the one a change puts a
 * task in, read under the task change's hold on the project's row, or the
 * one a list is filtered by. A milestone of another project is none, as an
 * unknown ID or one that isn't an ID is.
 *
 * @param db - Database client, or the change's transaction.
 * @param projectId - The task's project.
 * @param milestoneRef - The milestone's ID, as the page sent it (unvalidated input is fine).
 * @returns The milestone, or `null` when the project has none with that ID.
 */
export async function findProjectMilestone(
  db: DatabaseOrTransaction,
  projectId: string,
  milestoneRef: string,
): Promise<MilestoneSummary | null> {
  const parsed = idSchema.safeParse(milestoneRef);
  if (!parsed.success) {
    return null;
  }
  const [found] = await db
    .select(SUMMARY_COLUMNS)
    .from(projectMilestone)
    .where(and(eq(projectMilestone.id, parsed.data), eq(projectMilestone.projectId, projectId)));
  return found ? summaryOf(found) : null;
}

/**
 * Reads milestones by their IDs, for the tasks that name them: a task's own,
 * the ones its history names, a list's. Each comes with its project, which
 * the tasks module checks against the task's, so a row that names another
 * project's milestone never shows it.
 *
 * @param db - Database client, or a transaction.
 * @param ids - The milestones' IDs.
 * @returns Them, by ID; an ID no milestone has is left out.
 */
export async function milestonesByIds(
  db: DatabaseOrTransaction,
  ids: readonly string[],
): Promise<Map<string, MilestoneSummary>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return new Map();
  }
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(projectMilestone)
    .where(inArray(projectMilestone.id, unique));
  return new Map(rows.map((row) => [row.id, summaryOf(row)]));
}

/**
 * Lists the milestones a task's page offers to put the task in: the
 * project's open ones, and the one the task is in when it's closed (which
 * it may stay in), in the order the project lists them.
 *
 * @param db - Database client, or a transaction.
 * @param projectId - The task's project.
 * @param current - The milestone the task is in, or `null`.
 * @returns The milestones.
 */
export async function milestonesToChoose(
  db: DatabaseOrTransaction,
  projectId: string,
  current: string | null,
): Promise<MilestoneSummary[]> {
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(projectMilestone)
    .where(
      and(
        eq(projectMilestone.projectId, projectId),
        current === null
          ? isNull(projectMilestone.closedAt)
          : or(isNull(projectMilestone.closedAt), eq(projectMilestone.id, current)),
      ),
    )
    .orderBy(...MILESTONE_ORDER);
  return rows.map(summaryOf);
}

/** A project's milestones as its overview shows them: the open ones, and the latest closed. */
export interface OverviewMilestones {
  /** Its open milestones, in the order the project lists them. */
  open: MilestoneView[];
  /** Its closed milestones, the one closed most recently first: as many as were asked for. */
  closed: MilestoneView[];
  /** How many closed milestones it has in all, `closed` among them. */
  closedTotal: number;
}

/**
 * Reads a project's milestones for its overview (`src/server/tasks/`,
 * which counts their tasks): every open one, in the order the project lists
 * them, and the ones closed most recently, with how many are closed in all.
 * Everyone who reads the project reads them, so the tasks module checks who
 * reads it first. Its queries run side by side, on the pool.
 *
 * @param db - Database client: the pool, never a transaction.
 * @param projectId - The project.
 * @param closedShown - How many closed milestones to read.
 * @returns The milestones.
 */
export async function milestonesForOverview(
  db: Database,
  projectId: string,
  closedShown: number,
): Promise<OverviewMilestones> {
  const ofProject = eq(projectMilestone.projectId, projectId);
  const closedOnes = and(ofProject, isNotNull(projectMilestone.closedAt));
  const [open, closed, closedTotal] = await Promise.all([
    db
      .select(MILESTONE_COLUMNS)
      .from(projectMilestone)
      .where(and(ofProject, isNull(projectMilestone.closedAt)))
      .orderBy(...MILESTONE_ORDER),
    db
      .select(MILESTONE_COLUMNS)
      .from(projectMilestone)
      .where(closedOnes)
      .orderBy(desc(projectMilestone.closedAt), desc(projectMilestone.id))
      .limit(closedShown),
    db.$count(projectMilestone, closedOnes),
  ]);
  return { open, closed, closedTotal };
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
 * Refuses another open milestone when the project has as many open as it
 * may, and a new one (`adding`) when it has as many as it may in all, closed
 * ones included, which closing one doesn't change, so that's checked first.
 * Counted while the project is locked, so two changes at once can't both
 * take the last place.
 *
 * @param tx - The change's transaction, which locked the project.
 * @param projectId - The project.
 * @param adding - Whether the change adds a milestone (rather than reopening one it has).
 * @throws {ServiceError} `invalid` (`errors.projects.milestones.tooManyInAll`,
 *   `errors.projects.milestones.tooMany`).
 */
async function assertRoomForOpenMilestone(
  tx: DatabaseTransaction,
  projectId: string,
  adding: boolean,
): Promise<void> {
  const [counted] = await tx
    .select({
      all: count(),
      open: sql<number>`count(*) filter (where ${projectMilestone.closedAt} is null)`.mapWith(
        Number,
      ),
    })
    .from(projectMilestone)
    .where(eq(projectMilestone.projectId, projectId));
  if (adding && (counted?.all ?? 0) >= MAX_PROJECT_MILESTONES_IN_ALL) {
    throw new ServiceError('invalid', 'errors.projects.milestones.tooManyInAll', {
      maximum: MAX_PROJECT_MILESTONES_IN_ALL,
    });
  }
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
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived, when it has
 *   {@link MAX_PROJECT_MILESTONES_IN_ALL} already, closed ones included
 *   (`errors.projects.milestones.tooManyInAll`), or {@link MAX_PROJECT_MILESTONES} open
 *   (`errors.projects.milestones.tooMany`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function addProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: MilestoneInput & { project: string },
): Promise<{ id: string }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  const values = parseMilestoneInput(input);
  await assertProjectContentChangeLimit(ctx, actor);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockForMilestones(tx, actor, projectId);
    await assertRoomForOpenMilestone(tx, projectId, true);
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
 *   project), `rate_limited` past `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's
 *   archived.
 * @throws {ZodError} When a field isn't valid.
 */
export async function changeProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: MilestoneInput & { project: string; milestone: string },
): Promise<{ changed: boolean }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  const to = parseMilestoneInput(input);
  await assertProjectContentChangeLimit(ctx, actor);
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
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived or when reopening it
 *   would make too many open (`errors.projects.milestones.tooMany`).
 */
async function setClosed(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; milestone: string },
  closed: boolean,
): Promise<{ changed: boolean; name: string }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  await assertProjectContentChangeLimit(ctx, actor);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockForMilestones(tx, actor, projectId);
    const found = await findMilestone(tx, projectId, input.milestone);
    if ((found.closedAt !== null) === closed) {
      return { changed: false, name: found.name };
    }
    if (!closed) {
      await assertRoomForOpenMilestone(tx, projectId, false);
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
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived.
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
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived or when the project
 *   has {@link MAX_PROJECT_MILESTONES} open already (`errors.projects.milestones.tooMany`).
 */
export async function reopenProjectMilestone(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; milestone: string },
): Promise<{ changed: boolean; name: string }> {
  return setClosed(ctx, actor, input, false);
}
