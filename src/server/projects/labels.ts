/**
 * @file A project's labels (decision 0088): the names its tasks are sorted
 * and found by, like the staff's tags on requests (decision 0073) but the
 * project's own, read by everyone who reads it. Whoever edits the project
 * (`project:edit`: the staff who manage projects, and its lead while they
 * work on it) adds, changes, archives and restores them. A label has a key
 * made from its name that never changes, unique in its project, and is
 * archived, never deleted: the tasks that have it keep it.
 *
 * Each change counts against the person's limit
 * (`RATE_LIMITS.projectContentChangesPerUser`), then locks the project's row
 * (`lockProjectForChange`), so a project's label changes take turns: a new
 * key is chosen, and the labels in use ({@link MAX_PROJECT_LABELS}) and, for
 * a new one, all of them ({@link MAX_PROJECT_LABELS_IN_ALL}) are counted,
 * under that lock. Each is in the audit log, in its transaction. Which
 * labels a task has is task work, never changed here: the tasks module only
 * reads a project's labels through
 * {@link findProjectLabels}, {@link labelsByIds} and {@link labelsToChoose},
 * under its change's hold on the project's row (`FOR SHARE`), so a label
 * archived at the same moment takes turns with putting it on a task.
 */
import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction, DatabaseTransaction } from '@/db';
import { projectLabel } from '@/db/schema';
import { MAX_PROJECT_LABELS, MAX_PROJECT_LABELS_IN_ALL } from '@/lib/input-rules';
import { isLabelKey, labelKeyFromName, type LabelTone } from '@/lib/projects';
import { labelNameSchema, labelToneSchema } from '@/lib/validation';

import { assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { isUniqueViolation, notFoundError, ServiceError } from '../errors';
import {
  assertMayChange,
  assertNotArchived,
  getProjectAccess,
  type LockedProject,
  lockProjectForChange,
} from './access';
import assertProjectContentChangeLimit from './content-limit';

/** A project's label, as everyone who reads the project sees it. */
export interface LabelView {
  /** Its key in the project, which a change names it by. */
  key: string;
  /** Its name. */
  name: string;
  /** The tone it's shown in. */
  tone: LabelTone;
  /** Whether it's archived: no longer put on tasks. */
  archived: boolean;
}

/** The columns a change reads a label with. */
const LABEL_COLUMNS = {
  id: projectLabel.id,
  key: projectLabel.key,
  name: projectLabel.name,
  tone: projectLabel.tone,
  archivedAt: projectLabel.archivedAt,
};

/**
 * A label as a project's tasks name it (`src/server/tasks/`): what a task's
 * page, its history and the lists show of it, and the project it's of,
 * which the tasks module checks against the task's own.
 */
export interface LabelSummary extends LabelView {
  /** Its ID, which a task's rows name it by. */
  id: string;
  /** Its project. */
  projectId: string;
}

/** The columns a {@link LabelSummary} is read with. */
const SUMMARY_COLUMNS = {
  id: projectLabel.id,
  projectId: projectLabel.projectId,
  key: projectLabel.key,
  name: projectLabel.name,
  tone: projectLabel.tone,
  archivedAt: projectLabel.archivedAt,
};

/**
 * Turns a label's row into what a task names of it.
 *
 * @param row - The row, as {@link SUMMARY_COLUMNS} read it.
 * @param row.archivedAt - When it was archived, if it was.
 * @returns The label.
 */
function summaryOf({
  archivedAt,
  ...row
}: Omit<LabelSummary, 'archived'> & { archivedAt: Date | null }): LabelSummary {
  return { ...row, archived: archivedAt !== null };
}

/** What whoever edits a project fills in for a label. */
interface LabelInput {
  /** Its name. */
  name: string;
  /** Its tone (`LABEL_TONES`). */
  tone: string;
}

/**
 * Lists a project's labels for everyone who reads it: the ones in use first,
 * then the archived ones, each by name. A task names every label it has,
 * archived or not.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:view` there.
 * @param projectKey - The project's key, as its address names it.
 * @returns Its labels.
 * @throws {ServiceError} `not_found` when the project doesn't exist, isn't visible, or projects
 *   are off.
 */
export async function listProjectLabels(
  ctx: ServiceContext,
  actor: Actor,
  projectKey: string,
): Promise<LabelView[]> {
  const access = await getProjectAccess(ctx.db, actor, projectKey);
  const rows = await ctx.db
    .select({
      key: projectLabel.key,
      name: projectLabel.name,
      tone: projectLabel.tone,
      archivedAt: projectLabel.archivedAt,
    })
    .from(projectLabel)
    .where(eq(projectLabel.projectId, access.project.id))
    .orderBy(
      sql`${projectLabel.archivedAt} is not null`,
      sql`lower(${projectLabel.name})`,
      asc(projectLabel.id),
    );
  return rows.map(({ archivedAt, ...found }) => ({ ...found, archived: archivedAt !== null }));
}

/**
 * Finds a project's labels by their keys, for a task: the ones a change puts
 * on a task or takes off, read under the task change's hold on the project's
 * row, or the ones a list is filtered by. Archived ones are found too (a task
 * keeps them); a key the project has no label with, or that isn't a key, is
 * left out, as is every other project's label.
 *
 * @param db - Database client, or the change's transaction.
 * @param projectId - The task's project.
 * @param keys - The labels' keys, as the page sent them (unvalidated input is fine).
 * @returns The labels found, in ID order.
 */
export async function findProjectLabels(
  db: DatabaseOrTransaction,
  projectId: string,
  keys: readonly string[],
): Promise<LabelSummary[]> {
  const wellFormed = [...new Set(keys.filter(isLabelKey))];
  if (wellFormed.length === 0) {
    return [];
  }
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(projectLabel)
    .where(and(eq(projectLabel.projectId, projectId), inArray(projectLabel.key, wellFormed)))
    .orderBy(asc(projectLabel.id));
  return rows.map(summaryOf);
}

/**
 * Reads labels by their IDs, for the tasks that name them: the ones on a
 * task, the ones its history names, a list's. Each comes with its project,
 * which the tasks module checks against the task's, so a row that names
 * another project's label never shows it.
 *
 * @param db - Database client, or a transaction.
 * @param ids - The labels' IDs.
 * @returns Them, by ID; an ID no label has is left out.
 */
export async function labelsByIds(
  db: DatabaseOrTransaction,
  ids: readonly string[],
): Promise<Map<string, LabelSummary>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) {
    return new Map();
  }
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(projectLabel)
    .where(inArray(projectLabel.id, unique));
  return new Map(rows.map((row) => [row.id, summaryOf(row)]));
}

/**
 * Lists the labels a task's page offers to put on the task or take off: the
 * project's labels in use, and the archived ones the task has (which it
 * keeps until they're taken off), by name.
 *
 * @param db - Database client, or a transaction.
 * @param projectId - The task's project.
 * @param current - The IDs of the labels the task has.
 * @returns The labels.
 */
export async function labelsToChoose(
  db: DatabaseOrTransaction,
  projectId: string,
  current: readonly string[],
): Promise<LabelSummary[]> {
  const rows = await db
    .select(SUMMARY_COLUMNS)
    .from(projectLabel)
    .where(
      and(
        eq(projectLabel.projectId, projectId),
        current.length === 0
          ? isNull(projectLabel.archivedAt)
          : or(isNull(projectLabel.archivedAt), inArray(projectLabel.id, [...current])),
      ),
    )
    .orderBy(sql`lower(${projectLabel.name})`, asc(projectLabel.id));
  return rows.map(summaryOf);
}

/**
 * Validates what was filled in for a label.
 *
 * @param input - The form's fields.
 * @returns The cleaned values.
 * @throws {ZodError} When a field isn't valid.
 */
function parseLabelInput(input: LabelInput): { name: string; tone: LabelTone } {
  return { name: labelNameSchema.parse(input.name), tone: labelToneSchema.parse(input.tone) };
}

/**
 * Checks that the actor may change a project's labels as the request loaded
 * the project: not signed in as someone, and `project:edit` there.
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
 * Locks the project for a change to its labels and checks the actor's
 * rights again on the locked rows: the lead may edit through a company's
 * access, so their memberships are locked too.
 *
 * @param tx - The change's transaction.
 * @param actor - The acting user.
 * @param projectId - The project.
 * @returns The locked project.
 * @throws {ServiceError} `forbidden`, `not_found`, `invalid` (`errors.projects.archived`).
 */
async function lockForLabels(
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
 * Reads every label of a locked project, archived ones too.
 *
 * @param tx - The change's transaction, which locked the project.
 * @param projectId - The project.
 * @returns Its labels, as they are now.
 */
async function labelsOf(tx: DatabaseTransaction, projectId: string) {
  return tx
    .select(LABEL_COLUMNS)
    .from(projectLabel)
    .where(eq(projectLabel.projectId, projectId))
    .orderBy(asc(projectLabel.id));
}

/**
 * Finds one of a locked project's labels by its key.
 *
 * @param tx - The change's transaction, which locked the project.
 * @param projectId - The project.
 * @param key - The label's key, as the form sent it.
 * @returns The label.
 * @throws {ServiceError} `not_found` when the project has no such label.
 */
async function findLabel(tx: DatabaseTransaction, projectId: string, key: string) {
  if (!isLabelKey(key)) {
    throw notFoundError();
  }
  const [found] = await tx
    .select(LABEL_COLUMNS)
    .from(projectLabel)
    .where(and(eq(projectLabel.projectId, projectId), eq(projectLabel.key, key)));
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Refuses a new label when the project has as many as it may in all,
 * archived ones included, which archiving one doesn't change.
 *
 * @param inAll - How many labels it has, archived ones too, counted while the project is locked.
 * @throws {ServiceError} `invalid` (`errors.projects.labels.tooManyInAll`).
 */
function assertRoomForNewLabel(inAll: number): void {
  if (inAll >= MAX_PROJECT_LABELS_IN_ALL) {
    throw new ServiceError('invalid', 'errors.projects.labels.tooManyInAll', {
      maximum: MAX_PROJECT_LABELS_IN_ALL,
    });
  }
}

/**
 * Refuses another label in use when the project has as many as it may.
 *
 * @param inUse - How many of its labels aren't archived, counted while the project is locked.
 * @throws {ServiceError} `invalid` (`errors.projects.labels.tooMany`).
 */
function assertRoomForLabel(inUse: number): void {
  if (inUse >= MAX_PROJECT_LABELS) {
    throw new ServiceError('invalid', 'errors.projects.labels.tooMany', {
      maximum: MAX_PROJECT_LABELS,
    });
  }
}

/**
 * Runs a change that stores a label's name, telling a name another label of
 * the project has already (in any capitals) apart from other failures. The
 * unique index on the project and the name decides it; any other unique
 * violation is a fault and is thrown as it is.
 *
 * @param change - The change, a whole transaction.
 * @returns What the change returns.
 * @throws {ServiceError} `invalid` when the name is taken (`errors.projects.labels.nameTaken`).
 */
async function refusingTakenName<T>(change: () => Promise<T>): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (isUniqueViolation(error, 'project_label_name_idx')) {
      throw new ServiceError('invalid', 'errors.projects.labels.nameTaken');
    }
    throw error;
  }
}

/**
 * Adds a label to a project. Its key comes from its name
 * (`labelKeyFromName`), unlike any key a label of the project has ever had,
 * chosen while the project is locked so two adds at once can't pick one key.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key, and the label's name and tone.
 * @param input.project - The project's key.
 * @returns The new label's key.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived, when another of its
 *   labels has the name (`errors.projects.labels.nameTaken`), when it has
 *   {@link MAX_PROJECT_LABELS_IN_ALL} already, archived ones included
 *   (`errors.projects.labels.tooManyInAll`), or {@link MAX_PROJECT_LABELS} in use
 *   (`errors.projects.labels.tooMany`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function addProjectLabel(
  ctx: ServiceContext,
  actor: Actor,
  input: LabelInput & { project: string },
): Promise<{ key: string }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  const values = parseLabelInput(input);
  await assertProjectContentChangeLimit(ctx, actor);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      const locked = await lockForLabels(tx, actor, projectId);
      const labels = await labelsOf(tx, projectId);
      assertRoomForNewLabel(labels.length);
      assertRoomForLabel(labels.filter(({ archivedAt }) => archivedAt === null).length);
      const keys = new Set(labels.map(({ key }) => key));
      const key = labelKeyFromName(values.name, (candidate) => keys.has(candidate));
      await tx.insert(projectLabel).values({ projectId, key, ...values, createdBy: actor.id });
      await recordEvent(
        ctx,
        {
          action: 'project_label_added',
          actorUserId: actor.id,
          details: { project: locked.project.key, label: key, ...values },
        },
        tx,
      );
      return { key };
    }),
  );
}

/**
 * Changes a label's name and tone. Its key stays, so the tasks that have it,
 * their history and addresses that filter by it keep it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key, the label's key, and its new name and tone.
 * @param input.project - The project's key.
 * @param input.label - The label's key.
 * @returns Whether anything changed.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived or when another of
 *   its labels has the name (`errors.projects.labels.nameTaken`).
 * @throws {ZodError} When a field isn't valid.
 */
export async function changeProjectLabel(
  ctx: ServiceContext,
  actor: Actor,
  input: LabelInput & { project: string; label: string },
): Promise<{ changed: boolean }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  const to = parseLabelInput(input);
  await assertProjectContentChangeLimit(ctx, actor);
  return refusingTakenName(() =>
    ctx.db.transaction(async (tx) => {
      const locked = await lockForLabels(tx, actor, projectId);
      const found = await findLabel(tx, projectId, input.label);
      const from = { name: found.name, tone: found.tone };
      if (from.name === to.name && from.tone === to.tone) {
        return { changed: false };
      }
      await tx
        .update(projectLabel)
        .set({ ...to, updatedAt: sql`now()` })
        .where(eq(projectLabel.id, found.id));
      await recordEvent(
        ctx,
        {
          action: 'project_label_changed',
          actorUserId: actor.id,
          details: { project: locked.project.key, label: found.key, from, to },
        },
        tx,
      );
      return { changed: true };
    }),
  );
}

/**
 * Archives or restores a label: archived, it's no longer put on tasks, and
 * the tasks that have it keep it. Restoring one counts it among those in
 * use again, so it's refused when the project has as many as it may.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and the label's key.
 * @param input.project - The project's key.
 * @param input.label - The label's key.
 * @param archived - Whether it's to be archived (or restored).
 * @returns Whether it changed (it may have been so already), and its name, for the confirmation.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived or when restoring it
 *   would put too many in use (`errors.projects.labels.tooMany`).
 */
async function setArchived(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; label: string },
  archived: boolean,
): Promise<{ changed: boolean; name: string }> {
  const projectId = await projectToChange(ctx, actor, input.project);
  await assertProjectContentChangeLimit(ctx, actor);
  return ctx.db.transaction(async (tx) => {
    const locked = await lockForLabels(tx, actor, projectId);
    const found = await findLabel(tx, projectId, input.label);
    if ((found.archivedAt !== null) === archived) {
      return { changed: false, name: found.name };
    }
    if (!archived) {
      const labels = await labelsOf(tx, projectId);
      assertRoomForLabel(labels.filter(({ archivedAt }) => archivedAt === null).length);
    }
    await tx
      .update(projectLabel)
      .set({ archivedAt: archived ? sql`now()` : null, updatedAt: sql`now()` })
      .where(eq(projectLabel.id, found.id));
    await recordEvent(
      ctx,
      {
        action: archived ? 'project_label_archived' : 'project_label_restored',
        actorUserId: actor.id,
        details: { project: locked.project.key, label: found.key, name: found.name },
      },
      tx,
    );
    return { changed: true, name: found.name };
  });
}

/**
 * Archives a label: it's no longer put on tasks. The tasks that have it keep
 * it, and their history still names it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and the label's key.
 * @param input.project - The project's key.
 * @param input.label - The label's key.
 * @returns Whether it changed (it may have been archived already), and its name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived.
 */
export async function archiveProjectLabel(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; label: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input, true);
}

/**
 * Restores an archived label, so it can be put on tasks again.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:edit` there.
 * @param input - The project's key and the label's key.
 * @param input.project - The project's key.
 * @param input.label - The label's key.
 * @returns Whether it changed (it may not have been archived), and its name.
 * @throws {ServiceError} `signed_in_as`, `forbidden`, `not_found`, `rate_limited` past
 *   `RATE_LIMITS.projectContentChangesPerUser`, `invalid` while it's archived or when the project
 *   has {@link MAX_PROJECT_LABELS} in use already (`errors.projects.labels.tooMany`).
 */
export async function restoreProjectLabel(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; label: string },
): Promise<{ changed: boolean; name: string }> {
  return setArchived(ctx, actor, input, false);
}
