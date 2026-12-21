/**
 * @file Integration tests for planning to delete a project for good and
 * cancelling it (decision 0100): only an archived project, once, 14 days
 * ahead, by its key typed and with a recent confirmation; the other staff
 * Admins are emailed and nobody else; it's told only to the staff who manage
 * projects; it can't be restored meanwhile; and once the deletion has
 * started, the project is gone for everyone and can't be cancelled. What the
 * job then deletes is tested with the job. Which roles may do it is in the
 * authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { plannedDeletion, project, user } from '@/db/schema';

import {
  actorFor,
  atTheSameMoment,
  auditEvents,
  enableTwoFactor,
  minutesAgo,
  staffActor,
} from '../../../tests/integration/helpers';
import { cancelProjectDeletion, planProjectDeletion, startProjectDeletion } from './deletion';
import { deletionPlannedEmailFor } from './deletion-notice';
import showsProjects from './navigation';
import { restoreProject } from './projects';
import { getProject, listProjects } from './read';
import {
  companyPersonOf,
  ctx,
  db,
  staffMemberOf,
  storeProject,
  turnOnProjects,
} from './test-helpers';
import { projectsSeenBy, projectsWorkedOnBy } from './worked-on';

/** A day, in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/**
 * An archived project, and a staff Admin.
 *
 * @returns Both.
 */
async function archivedProject() {
  await turnOnProjects();
  const stored = await storeProject({ archivedAt: new Date() });
  return { ...stored, admin: await staffActor(db, 'platform_admin') };
}

/**
 * The plan to delete a project.
 *
 * @param projectId - The project.
 * @returns The stored rows.
 */
function plansFor(projectId: string) {
  return db.select().from(plannedDeletion).where(eq(plannedDeletion.projectId, projectId));
}

/**
 * Moves a plan's date into the past.
 *
 * @param projectId - The project.
 */
async function makeDue(projectId: string): Promise<void> {
  await db
    .update(plannedDeletion)
    .set({ dueAt: minutesAgo(1) })
    .where(eq(plannedDeletion.projectId, projectId));
}

describe('planProjectDeletion', () => {
  it('plans it 14 days ahead, by its key in either case, and names it by its key in the audit log', async () => {
    const { id, key, name, admin } = await archivedProject();
    const before = Date.now();
    const planned = await planProjectDeletion(ctx, admin, {
      project: key,
      confirmKey: ` ${key.toLowerCase()} `,
    });
    expect(planned.name).toBe(name);
    expect(Math.abs(planned.dueAt.getTime() - (before + 14 * DAY))).toBeLessThan(DAY / 12);
    expect(await plansFor(id)).toEqual([
      expect.objectContaining({ plannedBy: admin.id, dueAt: planned.dueAt }),
    ]);
    expect(await auditEvents(db, { action: 'project_deletion_planned' })).toEqual([
      expect.objectContaining({ actorUserId: admin.id, details: { projectKey: key } }),
    ]);
  });

  it('refuses one that isn’t archived, another key, and planning it twice', async () => {
    const { id, key, admin } = await archivedProject();
    const active = await storeProject();
    await expect(
      planProjectDeletion(ctx, admin, { project: active.key, confirmKey: active.key }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.deletion.archiveFirst' });
    for (const confirmKey of ['', 'ZZZ', active.key]) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await expect(
        planProjectDeletion(ctx, admin, { project: key, confirmKey }),
      ).rejects.toMatchObject({ code: 'invalid', key: 'errors.deletion.wrongKey' });
    }
    expect(await plansFor(id)).toEqual([]);
    await planProjectDeletion(ctx, admin, { project: key, confirmKey: key });
    await expect(
      planProjectDeletion(ctx, admin, { project: key, confirmKey: key }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.deletion.alreadyPlanned' });
  });

  it('asks for a confirmation from the last 15 minutes, which cancelling doesn’t', async () => {
    const { id, key } = await archivedProject();
    const { id: adminId } = await staffActor(db, 'platform_admin');
    await enableTwoFactor(db, adminId);
    const late = await actorFor(db, adminId, { confirmedAt: minutesAgo(16) });
    const input = { project: key, confirmKey: key };
    await expect(planProjectDeletion(ctx, late, input)).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    await planProjectDeletion(
      ctx,
      await actorFor(db, adminId, { confirmedAt: minutesAgo(1) }),
      input,
    );
    expect(await cancelProjectDeletion(ctx, late, { project: key })).toEqual({ changed: true });
    expect(await plansFor(id)).toEqual([]);
  });

  it('emails the other active staff Admins, unless it was cancelled meanwhile', async () => {
    const { key, name, admin } = await archivedProject();
    const other = await staffActor(db, 'platform_admin');
    const gone = await staffActor(db, 'platform_admin');
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, gone.id));
    await staffActor(db, 'manager');
    await planProjectDeletion(ctx, admin, { project: key, confirmKey: key });
    const queued = await db.query.queuedJob.findMany();
    const payloads = queued
      .filter(({ kind }) => kind === 'deletion-planned')
      .map(({ payload }) => payload as { recipientId: string; deletionId: string });
    expect(payloads.map(({ recipientId }) => recipientId)).toEqual([other.id]);
    const [payload] = payloads;
    if (!payload) {
      throw new Error('No email was queued.');
    }

    const email = await deletionPlannedEmailFor(ctx, payload);
    expect(email?.subject).toBe(`${name} (${key}) is going to be deleted for good`);
    expect(email?.text).toContain(`${ctx.baseUrl}/projects/${key}/settings`);

    await cancelProjectDeletion(ctx, other, { project: key });
    expect(await deletionPlannedEmailFor(ctx, payload)).toBeNull();
  });
});

describe('while it’s planned', () => {
  it('tells only the staff who manage projects, and can’t be restored until it’s cancelled', async () => {
    const { id, key, admin } = await archivedProject();
    const manager = await staffActor(db, 'manager');
    const member = await staffMemberOf(id, 'support');
    const { person } = await companyPersonOf(id, 'work', 'admin');
    const { dueAt } = await planProjectDeletion(ctx, admin, { project: key, confirmKey: key });

    expect((await getProject(ctx, admin, key)).deletionDueAt).toEqual(dueAt);
    expect((await getProject(ctx, manager, key)).deletionDueAt).toEqual(dueAt);
    expect((await getProject(ctx, member, key)).deletionDueAt).toBeNull();
    expect((await getProject(ctx, person, key)).deletionDueAt).toBeNull();

    await expect(restoreProject(ctx, manager, { project: key })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.deletion.restorePlanned',
    });
    expect(await cancelProjectDeletion(ctx, admin, { project: key })).toEqual({ changed: true });
    expect(await cancelProjectDeletion(ctx, admin, { project: key })).toEqual({ changed: false });
    expect(await auditEvents(db, { action: 'project_deletion_cancelled' })).toHaveLength(1);
    expect(await restoreProject(ctx, manager, { project: key })).toMatchObject({ changed: true });
  });
});

describe('startProjectDeletion', () => {
  it('starts only what’s due, and then the project is gone for everyone', async () => {
    const { id, key, admin } = await archivedProject();
    const member = await staffMemberOf(id, 'support');
    const { person } = await companyPersonOf(id, 'work', 'admin');
    expect(await startProjectDeletion(ctx, id)).toBe(false);
    await planProjectDeletion(ctx, admin, { project: key, confirmKey: key });
    expect(await startProjectDeletion(ctx, id)).toBe(false);
    await makeDue(id);
    expect(await startProjectDeletion(ctx, id)).toBe(true);
    // A later run goes on with it.
    expect(await startProjectDeletion(ctx, id)).toBe(true);

    for (const reader of [admin, member, person]) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await expect(getProject(ctx, reader, key)).rejects.toMatchObject({ code: 'not_found' });
      // eslint-disable-next-line no-await-in-loop -- one after the other
      expect((await listProjects(ctx, reader, { archived: true })).items).toEqual([]);

      const workedOn = projectsWorkedOnBy(db, reader);
      // eslint-disable-next-line no-await-in-loop -- one after the other
      expect(await db.select().from(workedOn)).toEqual([]);
    }
    expect(await showsProjects(ctx, member)).toBe(false);
    const seen = projectsSeenBy(db, admin);
    expect(await db.select().from(seen)).toEqual([]);
    await expect(cancelProjectDeletion(ctx, admin, { project: key })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(restoreProject(ctx, admin, { project: key })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('takes turns with cancelling: whoever comes second finds it decided', async () => {
    const { id, key, admin } = await archivedProject();
    await planProjectDeletion(ctx, admin, { project: key, confirmKey: key });
    await makeDue(id);
    const cancelledFirst = await atTheSameMoment(
      db,
      async (tx) => {
        await tx.select().from(project).where(eq(project.id, id)).for('no key update');
        await tx.delete(plannedDeletion).where(eq(plannedDeletion.projectId, id));
      },
      () => startProjectDeletion(ctx, id),
    );
    expect(cancelledFirst.second).toEqual({ status: 'fulfilled', value: false });

    await planProjectDeletion(ctx, admin, { project: key, confirmKey: key });
    const startedFirst = await atTheSameMoment(
      db,
      (tx) => tx.update(project).set({ deletionStartedAt: new Date() }).where(eq(project.id, id)),
      () => cancelProjectDeletion(ctx, admin, { project: key }),
    );
    expect(startedFirst.second).toMatchObject({
      status: 'rejected',
      reason: { code: 'not_found' },
    });
    expect(await plansFor(id)).toHaveLength(1);
  });

  it('never starts one that isn’t archived, whatever is planned', async () => {
    await turnOnProjects();
    const { id } = await storeProject();
    await db.insert(plannedDeletion).values({ projectId: id, dueAt: minutesAgo(1) });
    expect(await startProjectDeletion(ctx, id)).toBe(false);
    const [stored] = await db
      .select({ startedAt: project.deletionStartedAt })
      .from(project)
      .where(eq(project.id, id));
    expect(stored).toEqual({ startedAt: null });
  });
});
