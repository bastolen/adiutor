/**
 * @file Integration tests for how a task is changed (decision 0088): the
 * checks as the request loaded the task, the checks again on locked rows
 * (a company that lost its access or an archived project meanwhile), and
 * the project's row taken `FOR SHARE`, so changes to different tasks of one
 * project don't wait for each other while a change to who's in the project
 * still waits for them.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { project, projectCompany, task } from '@/db/schema';

import {
  atTheSameMoment,
  saveSettings,
  signedInAs,
  storeTask,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { lockProjectForChange } from '../projects';
import { changeTask, taskToChange } from './change';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
});

/**
 * Renames a task through {@link changeTask}, as the services' changes do.
 *
 * @param actor - Who changes it.
 * @param ref - The task.
 * @returns What the change saw: the locked task's title and whether the actor may work.
 */
async function rename(actor: Actor, ref: string) {
  const access = await taskToChange(ctx, actor, ref, 'project:work');
  return changeTask(ctx, actor, access, 'project:work', async (tx, locked) => {
    await tx.update(task).set({ title: 'Renamed' }).where(eq(task.id, locked.task.id));
    return { title: locked.task.title, works: locked.permissions.has('project:work') };
  });
}

/**
 * How a change ends for someone.
 *
 * @param run - The change.
 * @returns `done`, or the service error's code and message.
 */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
    return 'done';
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

describe('taskToChange and changeTask', () => {
  it('runs the change on the locked task, with what the actor may do now', async () => {
    const stored = await storeTask(db, world.project.id);
    expect(await rename(world.worker, `${world.key.toLowerCase()}-1`)).toEqual({
      title: stored.title,
      works: true,
    });
    const [after] = await db.select().from(task).where(eq(task.id, stored.id));
    expect(after?.title).toBe('Renamed');
  });

  it('refuses whoever may not, and finds no task the actor can not see', async () => {
    await storeTask(db, world.project.id);
    const ref = `${world.key}-1`;
    expect(await outcome(() => rename(world.follower, ref))).toBe('forbidden: errors.forbidden');
    expect(await outcome(() => rename(world.outsider, ref))).toBe('not_found: errors.notFound');
    expect(await outcome(() => rename(world.worker, `${world.key}-2`))).toBe(
      'not_found: errors.notFound',
    );
    expect(await outcome(() => rename(world.worker, 'nonsense'))).toBe(
      'not_found: errors.notFound',
    );
    expect(await outcome(() => rename(signedInAs(world.worker, world.manager), ref))).toMatch(
      /^signed_in_as/,
    );
    await saveSettings(db, { 'projects.enabled': false });
    expect(await outcome(() => rename(world.staff, ref))).toBe('not_found: errors.notFound');
  });

  it('refuses a change that waited for the company to lose its access', async () => {
    await storeTask(db, world.project.id);
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        await lockProjectForChange(tx, world.manager, world.project.id, 'project:manage');
        await tx
          .delete(projectCompany)
          .where(
            and(
              eq(projectCompany.projectId, world.project.id),
              eq(projectCompany.companyId, world.workCompanyId),
            ),
          );
      },
      () => rename(world.worker, `${world.key}-1`),
    );
    expect(second.status === 'rejected' && second.reason).toMatchObject({ code: 'forbidden' });
  });

  it('refuses a change that waited for the project to be archived', async () => {
    await storeTask(db, world.project.id);
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        await lockProjectForChange(tx, world.manager, world.project.id, 'project:manage');
        await tx
          .update(project)
          .set({ archivedAt: new Date() })
          .where(eq(project.id, world.project.id));
      },
      () => rename(world.staff, `${world.key}-1`),
    );
    expect(second.status === 'rejected' && second.reason).toMatchObject({
      code: 'invalid',
      key: 'errors.projects.archived',
    });
  });

  it("doesn't make a change to one task wait for a change to another", async () => {
    const first = await storeTask(db, world.project.id);
    await storeTask(db, world.project.id, { title: 'Cookie banner copy' });
    const access = await taskToChange(ctx, world.staff, `${world.key}-1`, 'project:work');
    const { promise: release, resolve: done } = Promise.withResolvers<void>();
    const { promise: holding, resolve: held } = Promise.withResolvers<void>();
    const firstChange = changeTask(ctx, world.staff, access, 'project:work', async (tx, locked) => {
      await tx.update(task).set({ title: 'Held' }).where(eq(task.id, locked.task.id));
      held();
      await release;
    });
    try {
      await holding;
      // Another task of the project changes while the first change still holds its locks; one
      // that waited for it would lose the race, and the first change is let go all the same.
      const timeout = new Promise<'waited'>((resolve) => {
        setTimeout(() => resolve('waited'), 3_000);
      });
      expect(await Promise.race([rename(world.worker, `${world.key}-2`), timeout])).toMatchObject({
        title: 'Cookie banner copy',
      });
    } finally {
      done();
      await firstChange;
    }
    const [after] = await db.select().from(task).where(eq(task.id, first.id));
    expect(after?.title).toBe('Held');
  });
});
