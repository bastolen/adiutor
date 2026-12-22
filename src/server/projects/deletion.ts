/**
 * @file Deleting a project for good (decision 0100): a staff Admin plans it
 * for an archived project, it waits `DELETION_WAIT_DAYS`, during which any
 * staff Admin can cancel it, and the `planned-deletions` job then deletes it.
 * The job works above this module and the tasks': it starts what's due
 * ({@link startProjectDeletion}), has the tasks delete themselves a few at a
 * time, and ends here ({@link finishProjectDeletion}). From the moment it's
 * started the project is "not found" for everyone, so nobody reads one
 * that's half gone, and nothing can stop it.
 *
 * Planning, cancelling and starting each hold the project's row, so they
 * take turns.
 */
import { and, asc, eq, lte, notInArray, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import {
  plannedDeletion,
  project,
  projectLabel,
  projectMilestone,
  retiredProjectKey,
} from '@/db/schema';
import { DELETION_WAIT_DAYS } from '@/lib/deletion';
import { projectKeySchema } from '@/lib/validation';

import { assertMayDeleteForGood, assertNotSignedInAs } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import type { ServiceContext } from '../context';
import { ServiceError } from '../errors';
import { forgetProjectCopies, lockCompanyCopies } from '../forget-company-copies';
import { tellStaffAdminsOfPlannedDeletion } from '../planned-deletion-notice';
import { assertMayChange, getProjectAccess, lockProjectForChange } from './access';
import { lockProjectKeys } from './projects';
import { readProjectsEnabled } from './setting';

/**
 * Plans to delete an archived project for good, with its tasks and all they
 * hold, and emails the other staff Admins, who can cancel it as well.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:delete` (staff Admins), and a confirmation with
 *   their second step from the last 15 minutes.
 * @param input - Form input.
 * @param input.project - The project's key.
 * @param input.confirmKey - Its key as they typed it to confirm, in either case.
 * @returns The project's name, and when it's due, for the confirmation.
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `not_found`, `forbidden`,
 *   `invalid` when the key typed isn't the project's (`errors.deletion.wrongKey`) or it isn't
 *   archived (`errors.deletion.archiveFirst`), `confirmation_required`, `rate_limited` past
 *   `RATE_LIMITS.deletionsPerUser`, `conflict` when it's planned already
 *   (`errors.deletion.alreadyPlanned`).
 */
export async function planProjectDeletion(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string; confirmKey: string },
): Promise<{ name: string; dueAt: Date }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:delete');
  const typed = projectKeySchema.safeParse(input.confirmKey);
  if (!typed.success || typed.data !== access.project.key) {
    throw new ServiceError('invalid', 'errors.deletion.wrongKey');
  }
  await assertMayDeleteForGood(ctx, actor);

  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:delete');
    if (locked.project.archivedAt === null) {
      throw new ServiceError('invalid', 'errors.deletion.archiveFirst');
    }
    const [planned] = await tx
      .insert(plannedDeletion)
      .values({
        projectId: locked.project.id,
        dueAt: sql`now() + make_interval(days => ${DELETION_WAIT_DAYS})`,
        plannedBy: actor.id,
      })
      .onConflictDoNothing({ target: plannedDeletion.projectId })
      .returning({ id: plannedDeletion.id, dueAt: plannedDeletion.dueAt });
    if (!planned) {
      throw new ServiceError('conflict', 'errors.deletion.alreadyPlanned');
    }
    await recordEvent(
      ctx,
      {
        action: 'project_deletion_planned',
        actorUserId: actor.id,
        targetUserId: null,
        details: { projectKey: locked.project.key },
      },
      tx,
    );
    await tellStaffAdminsOfPlannedDeletion(tx, { deletionId: planned.id, byUserId: actor.id });
    return { name: locked.project.name, dueAt: planned.dueAt };
  });
}

/**
 * Cancels a project's planned deletion, which leaves it archived. It asks
 * for no confirmation with a second step: it gives nothing away, and stopping
 * a mistake shouldn't wait for one.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `project:delete` (staff Admins).
 * @param input - Form input.
 * @param input.project - The project's key.
 * @returns Whether it was still planned (someone else may have cancelled it).
 * @throws {ServiceError} `signed_in_as` while signed in as someone, `forbidden`, `not_found`, also
 *   once the deletion has started.
 */
export async function cancelProjectDeletion(
  ctx: ServiceContext,
  actor: Actor,
  input: { project: string },
): Promise<{ changed: boolean }> {
  assertNotSignedInAs(actor);
  const access = await getProjectAccess(ctx.db, actor, input.project);
  assertMayChange(actor, access, 'project:delete');
  return ctx.db.transaction(async (tx) => {
    const locked = await lockProjectForChange(tx, actor, access.project.id, 'project:delete');
    const cancelled = await tx
      .delete(plannedDeletion)
      .where(eq(plannedDeletion.projectId, locked.project.id))
      .returning({ id: plannedDeletion.id });
    if (cancelled.length === 0) {
      return { changed: false };
    }
    await recordEvent(
      ctx,
      {
        action: 'project_deletion_cancelled',
        actorUserId: actor.id,
        targetUserId: null,
        details: { projectKey: locked.project.key },
      },
      tx,
    );
    return { changed: true };
  });
}

/**
 * Finds the next project whose deletion is due: first one that an earlier
 * run started and didn't finish, then the one that has been due longest.
 *
 * @param ctx - Service context, or just a database client.
 * @param ctx.db - Where to look.
 * @param except - Projects to pass over, since this run is done with them.
 * @returns Its ID, or `null` when nothing is due or projects are off.
 */
export async function nextProjectToDelete(
  ctx: Pick<ServiceContext, 'db'>,
  except: readonly string[],
): Promise<string | null> {
  if (!(await readProjectsEnabled(ctx.db))) {
    return null;
  }
  const [found] = await ctx.db
    .select({ id: project.id })
    .from(plannedDeletion)
    .innerJoin(project, eq(project.id, plannedDeletion.projectId))
    .where(
      and(
        lte(plannedDeletion.dueAt, sql`now()`),
        except.length > 0 ? notInArray(project.id, [...except]) : undefined,
      ),
    )
    .orderBy(sql`${project.deletionStartedAt} asc nulls last`, asc(plannedDeletion.dueAt))
    .limit(1);
  return found?.id ?? null;
}

/**
 * Starts a project's deletion if it's still planned, due and archived while
 * its row is locked, so it takes turns with cancelling it. One that was
 * started before stays started. Starting it throws away the copies of
 * companies' data that could hold the project (`forgetProjectCopies`).
 *
 * @param ctx - Service context, or just a database client.
 * @param ctx.db - The database.
 * @param projectId - The project ({@link nextProjectToDelete}).
 * @returns Whether it's being deleted now.
 */
export async function startProjectDeletion(
  ctx: Pick<ServiceContext, 'db'>,
  projectId: string,
): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    // Before the project's row (step 6 of "Lock order"): a copy started meanwhile waits for this.
    await lockCompanyCopies(tx);
    const [locked] = await tx
      .select({
        key: project.key,
        archivedAt: project.archivedAt,
        startedAt: project.deletionStartedAt,
      })
      .from(project)
      .where(eq(project.id, projectId))
      .for('no key update');
    if (!locked || locked.archivedAt === null || !(await readProjectsEnabled(tx))) {
      return false;
    }
    if (locked.startedAt !== null) {
      return true;
    }
    const [due] = await tx
      .select({ id: plannedDeletion.id })
      .from(plannedDeletion)
      .where(and(eq(plannedDeletion.projectId, projectId), lte(plannedDeletion.dueAt, sql`now()`)));
    if (!due) {
      return false;
    }
    // From now on the project is "not found", so no later copy has it; the copies that could
    // have it go now (decision 0103).
    await forgetProjectCopies(tx, { id: projectId, key: locked.key });
    await tx
      .update(project)
      .set({ deletionStartedAt: sql`now()` })
      .where(eq(project.id, projectId));
    return true;
  });
}

/**
 * Locks a project whose deletion has started, for deleting some of its tasks
 * in the same transaction, so two runs of the job take turns.
 *
 * @param tx - The transaction.
 * @param projectId - The project.
 * @returns Whether it's there and being deleted.
 */
export async function lockProjectBeingDeleted(
  tx: DatabaseTransaction,
  projectId: string,
): Promise<boolean> {
  const [locked] = await tx
    .select({ startedAt: project.deletionStartedAt })
    .from(project)
    .where(eq(project.id, projectId))
    .for('update');
  return locked !== undefined && locked.startedAt !== null;
}

/**
 * Ends a project's deletion once its tasks are gone: deletes its labels, its
 * milestones and the project, with who was in it and the plan itself, and
 * keeps its key as taken.
 *
 * @param ctx - Service context.
 * @param projectId - The project.
 * @returns Whether it deleted it (another run may have).
 */
export async function finishProjectDeletion(
  ctx: ServiceContext,
  projectId: string,
): Promise<boolean> {
  return ctx.db.transaction(async (tx) => {
    // Before the project's row, as a new project's key is checked: nobody takes the key in between.
    await lockProjectKeys(tx);
    if (!(await lockProjectBeingDeleted(tx, projectId))) {
      return false;
    }
    await tx.delete(projectLabel).where(eq(projectLabel.projectId, projectId));
    await tx.delete(projectMilestone).where(eq(projectMilestone.projectId, projectId));
    const [deleted] = await tx
      .delete(project)
      .where(eq(project.id, projectId))
      .returning({ key: project.key });
    if (!deleted) {
      return false;
    }
    await tx.insert(retiredProjectKey).values({ key: deleted.key }).onConflictDoNothing();
    await recordEvent(
      ctx,
      {
        action: 'project_deleted',
        // The job deletes it; who planned it is in the event of that.
        actorUserId: null,
        targetUserId: null,
        details: { projectKey: deleted.key },
      },
      tx,
    );
    return true;
  });
}
