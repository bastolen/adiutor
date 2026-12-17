/**
 * @file Integration tests for creating tasks (decision 0088): each project
 * numbers its own tasks from 1, also when two are created at once; who may
 * create one (whoever works on the project), and that everyone else is
 * refused, or told the project doesn't exist when they can't see it; its
 * creator and the lead subscribed while the lead works on the project; an
 * archived project, signing in as someone and projects being off; links to
 * the staff's pages kept out of the description; and the rate limit.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectCompany, task, taskParticipant, user } from '@/db/schema';
import { RATE_LIMITS } from '@/server/rate-limit';

import {
  atTheSameMoment,
  deactivateCompany,
  fillRateLimitBucket,
  saveSettings,
  signedInAs,
  storeProject,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { lockProjectForChange } from '../projects';
import { createTask, type NewTask } from './create';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
});

/**
 * A new task's form in the world's project.
 *
 * @param values - What differs from a title alone.
 * @returns The form.
 */
function form(values: Partial<NewTask> = {}): NewTask {
  return {
    project: world.key,
    title: 'Replace the hero image',
    description: '',
    priority: 'normal',
    due: '',
    ...values,
  };
}

/**
 * Reads a task by its project and number.
 *
 * @param projectId - The project.
 * @param number - Its number there.
 * @returns The row, if there is one.
 */
async function taskNumbered(projectId: string, number: number) {
  const [found] = await db
    .select()
    .from(task)
    .where(and(eq(task.projectId, projectId), eq(task.number, number)));
  return found;
}

/**
 * How creating a task ends for someone.
 *
 * @param actor - Who creates it.
 * @param values - What differs in the form.
 * @returns `created`, or the service error's code and message.
 */
async function tryCreate(actor: Actor, values: Partial<NewTask> = {}): Promise<string> {
  try {
    await createTask(ctx, actor, form(values));
    return 'created';
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

describe('createTask', () => {
  it('numbers each project its own tasks from 1, and stores what the form says', async () => {
    const first = await createTask(
      ctx,
      world.worker,
      form({ description: 'The **new** one.', priority: 'high', due: '2026-12-18' }),
    );
    const second = await createTask(ctx, world.staff, form({ title: 'Cookie banner copy' }));
    const other = await storeProject(db, { key: 'TDEF' });
    await db.insert(task).values({ projectId: other.id, number: 1, title: 'Elsewhere' });
    expect(first.reference).toBe(`${world.key}-1`);
    expect(second.reference).toBe(`${world.key}-2`);

    const stored = await taskNumbered(world.project.id, 1);
    expect(stored).toMatchObject({
      title: 'Replace the hero image',
      description: 'The **new** one.',
      descriptionFormat: 'markdown',
      descriptionEditedAt: null,
      status: 'todo',
      priority: 'high',
      dueOn: '2026-12-18',
      createdBy: world.worker.id,
    });
    expect(stored?.lastActivityAt).toEqual(stored?.createdAt);
    const [counted] = await db
      .select({ lastNumber: project.lastNumber })
      .from(project)
      .where(eq(project.id, world.project.id));
    expect(counted?.lastNumber).toBe(2);
    expect((await taskNumbered(world.project.id, 2))?.dueOn).toBeNull();
  });

  it('subscribes its creator, and the lead while they work on the project', async () => {
    /**
     * Who's subscribed to one of the project's tasks.
     *
     * @param number - Its number there.
     * @returns Their user IDs, sorted.
     */
    const subscribersOf = async (number: number) => {
      const created = await taskNumbered(world.project.id, number);
      const rows = await db
        .select({ userId: taskParticipant.userId, role: taskParticipant.role })
        .from(taskParticipant)
        .where(eq(taskParticipant.taskId, created?.id ?? ''));
      expect(rows.every(({ role }) => role === 'subscriber')).toBe(true);
      return rows.map(({ userId }) => userId).sort();
    };
    await db
      .update(project)
      .set({ leadId: world.staff.id })
      .where(eq(project.id, world.project.id));

    await createTask(ctx, world.worker, form());
    expect(await subscribersOf(1)).toEqual([world.worker.id, world.staff.id].sort());
    await createTask(ctx, world.staff, form());
    expect(await subscribersOf(2)).toEqual([world.staff.id]);

    // A lead who no longer works on the project doesn't count, so isn't subscribed.
    await db.update(user).set({ platformRole: 'finance' }).where(eq(user.id, world.staff.id));
    await createTask(ctx, world.worker, form());
    expect(await subscribersOf(3)).toEqual([world.worker.id]);
  });

  it('gives two tasks created at the same moment the next two numbers', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // The first creation, holding the project's row until the second waits for it.
        await lockProjectForChange(tx, world.staff, world.project.id, 'project:work');
        await tx.update(project).set({ lastNumber: 1 }).where(eq(project.id, world.project.id));
        await tx.insert(task).values({ projectId: world.project.id, number: 1, title: 'First' });
      },
      () => createTask(ctx, world.worker, form({ title: 'Second' })),
    );
    expect(second).toEqual({ status: 'fulfilled', value: { reference: `${world.key}-2` } });
  });

  it('lets whoever works on the project create one, and refuses everyone else', async () => {
    expect(await tryCreate(world.worker)).toBe('created');
    expect(await tryCreate(world.staff)).toBe('created');
    expect(await tryCreate(world.watcher)).toBe('forbidden: errors.forbidden');
    expect(await tryCreate(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await tryCreate(world.finance)).toBe('forbidden: errors.forbidden');
    // Managers see and manage every project, and work on it once they're one of its members.
    expect(await tryCreate(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await tryCreate(world.otherStaff)).toBe('not_found: errors.notFound');
    expect(await tryCreate(world.outsider)).toBe('not_found: errors.notFound');
  });

  it('refuses an archived project, signing in as someone and a deactivated company', async () => {
    const archived = await storeTaskProject({ archived: true });
    expect(await tryCreate(archived.worker, { project: archived.key })).toBe(
      'invalid: errors.projects.archived',
    );
    expect(await tryCreate(signedInAs(world.worker, world.manager))).toMatch(/^signed_in_as/);
    await deactivateCompany(db, world.workCompanyId);
    expect(await tryCreate(world.worker)).toBe('not_found: errors.notFound');
  });

  it('finds no project while projects are off', async () => {
    await saveSettings(db, { 'projects.enabled': false });
    expect(await tryCreate(world.staff)).toBe('not_found: errors.notFound');
  });

  it('refuses a company that lost its access while the task was being created', async () => {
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
      () => createTask(ctx, world.worker, form()),
    );
    expect(second.status).toBe('rejected');
    expect(second.status === 'rejected' && second.reason).toMatchObject({ code: 'forbidden' });
    expect(await taskNumbered(world.project.id, 1)).toBeUndefined();
  });

  it("keeps links to the staff's pages out of the description, as their text", async () => {
    await createTask(
      ctx,
      world.staff,
      form({
        description: `See [Ann](${ctx.baseUrl}/admin/users/1) and [the site](https://adiutor.dev).`,
      }),
    );
    expect((await taskNumbered(world.project.id, 1))?.description).toBe(
      'See Ann and [the site](https://adiutor.dev).',
    );
  });

  it('refuses invalid fields and counts tasks against the rate limit', async () => {
    await expect(createTask(ctx, world.worker, form({ title: ' ' }))).rejects.toBeInstanceOf(
      ZodError,
    );
    await expect(createTask(ctx, world.worker, form({ due: '2026-02-30' }))).rejects.toBeInstanceOf(
      ZodError,
    );
    await expect(
      createTask(ctx, world.worker, form({ priority: 'urgent' })),
    ).rejects.toBeInstanceOf(ZodError);
    await fillRateLimitBucket(db, `task:user:${world.worker.id}`, RATE_LIMITS.tasksPerUser.limit);
    expect(await tryCreate(world.worker)).toBe('rate_limited: errors.tooManyAttempts');
  });
});
