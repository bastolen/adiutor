/**
 * @file Integration tests for subscribing to a task (decision 0088): everyone
 * in the project subscribes and unsubscribes themselves, without a history
 * entry, while it isn't archived, and a staff Admin or Manager who only sees
 * it once they've joined it; whoever works on it subscribes the people in it
 * by their key and unsubscribes anyone subscribed, never staff the project
 * doesn't show; signing in as someone and the limits; and the list the dialog
 * shows, without a user ID, of the people in the project.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectCompany, task, taskEntry, taskParticipant, user } from '@/db/schema';

import {
  fillRateLimitBucket,
  inSequence,
  signedInAs,
  storeProjectMember,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { RATE_LIMITS } from '../rate-limit';
import { MAX_TASK_PEOPLE_CHANGES } from './assignees';
import { loadSubscribers } from './participants';
import personKey from './person-key';
import {
  changeTaskSubscribers,
  listTaskSubscribable,
  subscribeToTask,
  unsubscribeFromTask,
} from './subscribers';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id)).id;
  ref = `${world.key}-1`;
});

/**
 * Someone's key in the world's project.
 *
 * @param actor - The person.
 * @returns Their key.
 */
function keyOf(actor: Actor): string {
  return personKey(world.project.id, actor.id);
}

/**
 * How a change ends.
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

/**
 * The IDs of the people subscribed to the task, sorted.
 *
 * @returns Them.
 */
async function subscriberIds(): Promise<string[]> {
  const rows = await db
    .select({ userId: taskParticipant.userId })
    .from(taskParticipant)
    .where(and(eq(taskParticipant.taskId, taskId), eq(taskParticipant.role, 'subscriber')));
  return rows.map(({ userId }) => userId).sort();
}

/**
 * Sorts user IDs.
 *
 * @param people - The people.
 * @returns Their IDs, sorted.
 */
function idsOf(...people: Actor[]): string[] {
  return people.map(({ id }) => id).sort();
}

describe('subscribing yourself', () => {
  it('subscribes and unsubscribes everyone in the project, without a history entry', async () => {
    const readers = [world.worker, world.watcher, world.follower, world.staff, world.finance];
    const [before] = await db.select().from(task).where(eq(task.id, taskId));
    expect(
      await inSequence(readers, (reader) => subscribeToTask(ctx, reader, { task: ref })),
    ).toEqual(readers.map(() => ({ subscribed: true })));
    expect(await subscribeToTask(ctx, world.watcher, { task: ref })).toEqual({
      subscribed: false,
    });
    expect(await subscriberIds()).toEqual(idsOf(...readers));

    expect(await unsubscribeFromTask(ctx, world.watcher, { task: ref })).toEqual({
      unsubscribed: true,
    });
    expect(await unsubscribeFromTask(ctx, world.watcher, { task: ref })).toEqual({
      unsubscribed: false,
    });
    expect(await subscriberIds()).toEqual(
      idsOf(...readers.filter((reader) => reader !== world.watcher)),
    );
    expect(await db.select().from(taskEntry).where(eq(taskEntry.taskId, taskId))).toEqual([]);
    const [after] = await db.select().from(task).where(eq(task.id, taskId));
    expect(after?.lastActivityAt).toEqual(before?.lastActivityAt);
  });

  it('lets a staff Admin or Manager who only sees the project follow its tasks once they join it', async () => {
    expect(await outcome(() => subscribeToTask(ctx, world.manager, { task: ref }))).toBe(
      'forbidden: errors.forbidden',
    );
    expect(await outcome(() => unsubscribeFromTask(ctx, world.manager, { task: ref }))).toBe(
      'forbidden: errors.forbidden',
    );
    expect(await subscriberIds()).toEqual([]);

    await storeProjectMember(db, world.project.id, world.manager.id);
    expect(await subscribeToTask(ctx, world.manager, { task: ref })).toEqual({ subscribed: true });
    expect(await subscriberIds()).toEqual(idsOf(world.manager));
  });

  it('keeps someone assigned when they unsubscribe', async () => {
    await storeTaskParticipant(db, taskId, world.staff.id, 'assignee');
    await storeTaskParticipant(db, taskId, world.staff.id, 'subscriber');
    await unsubscribeFromTask(ctx, world.staff, { task: ref });
    expect(
      await db
        .select({ role: taskParticipant.role })
        .from(taskParticipant)
        .where(eq(taskParticipant.taskId, taskId)),
    ).toEqual([{ role: 'assignee' }]);
  });

  it('refuses whoever may not see the task, an archived project, signing in as someone and too many changes', async () => {
    expect(await outcome(() => subscribeToTask(ctx, world.outsider, { task: ref }))).toBe(
      'not_found: errors.notFound',
    );
    expect(await outcome(() => subscribeToTask(ctx, world.otherStaff, { task: ref }))).toBe(
      'not_found: errors.notFound',
    );
    expect(
      await outcome(() =>
        subscribeToTask(ctx, signedInAs(world.worker, world.manager), { task: ref }),
      ),
    ).toMatch(/^signed_in_as/);

    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await outcome(() => subscribeToTask(ctx, world.watcher, { task: ref }))).toBe(
      'invalid: errors.projects.archived',
    );
    expect(await outcome(() => unsubscribeFromTask(ctx, world.staff, { task: ref }))).toBe(
      'invalid: errors.projects.archived',
    );
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));

    await fillRateLimitBucket(
      db,
      `task-change:user:${world.watcher.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await outcome(() => subscribeToTask(ctx, world.watcher, { task: ref }))).toBe(
      'rate_limited: errors.tooManyAttempts',
    );
    expect(await subscriberIds()).toEqual([]);
  });
});

describe('changeTaskSubscribers', () => {
  it('subscribes the people in the project by their key, and unsubscribes anyone subscribed', async () => {
    expect(
      await changeTaskSubscribers(ctx, world.worker, {
        task: ref,
        add: [keyOf(world.watcher), keyOf(world.follower), keyOf(world.finance)],
        remove: [],
      }),
    ).toEqual({ added: 3, removed: 0 });
    expect(await subscriberIds()).toEqual(idsOf(world.watcher, world.follower, world.finance));

    // Someone who has left the project can still be unsubscribed, though nobody may add them.
    await db
      .delete(projectCompany)
      .where(
        and(
          eq(projectCompany.projectId, world.project.id),
          eq(projectCompany.companyId, world.followCompanyId),
        ),
      );
    expect(
      await changeTaskSubscribers(ctx, world.staff, {
        task: ref,
        add: [keyOf(world.watcher)],
        remove: [keyOf(world.follower), keyOf(world.worker)],
      }),
    ).toEqual({ added: 0, removed: 1 });
    expect(await subscriberIds()).toEqual(idsOf(world.watcher, world.finance));
    expect(await db.select().from(taskEntry).where(eq(taskEntry.taskId, taskId))).toEqual([]);
  });

  it('subscribes only the people in the project now', async () => {
    const notSubscribable = 'invalid: errors.tasks.notSubscribable';
    /**
     * How subscribing someone ends.
     *
     * @param person - Whom the worker subscribes.
     * @returns How it ends.
     */
    const subscribe = (person: Actor) =>
      outcome(() =>
        changeTaskSubscribers(ctx, world.worker, { task: ref, add: [keyOf(person)], remove: [] }),
      );
    expect(await subscribe(world.manager)).toBe(notSubscribable);
    expect(await subscribe(world.otherStaff)).toBe(notSubscribable);
    expect(await subscribe(world.outsider)).toBe(notSubscribable);
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, world.staff.id));
    expect(await subscribe(world.staff)).toBe(notSubscribable);
    expect(await subscriberIds()).toEqual([]);
  });

  it('lets whoever works on the project change others, and refuses everyone else', async () => {
    /**
     * How changing no one's subscription ends for someone.
     *
     * @param actor - Who changes it.
     * @returns How it ends.
     */
    const change = (actor: Actor) =>
      outcome(() => changeTaskSubscribers(ctx, actor, { task: ref, add: [], remove: [] }));
    expect(await change(world.worker)).toBe('done');
    expect(await change(world.staff)).toBe('done');
    expect(await change(world.watcher)).toBe('forbidden: errors.forbidden');
    expect(await change(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await change(world.finance)).toBe('forbidden: errors.forbidden');
    expect(await change(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await change(world.outsider)).toBe('not_found: errors.notFound');
    expect(await change(signedInAs(world.worker, world.manager))).toMatch(/^signed_in_as/);
    await expect(
      changeTaskSubscribers(ctx, world.worker, {
        task: ref,
        add: [],
        remove: Array.from({ length: MAX_TASK_PEOPLE_CHANGES + 1 }, (_, n) => `key${n}`),
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });
});

describe('listTaskSubscribable', () => {
  it('lists the people in the project by key and name, never a staff member it does not show', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    const listed = await listTaskSubscribable(ctx, world.worker, ref);

    const inProject = [world.worker, world.watcher, world.follower, world.staff, world.finance].map(
      (person) => ({
        key: keyOf(person),
        name: person.name,
        staff: person.platformRole !== null,
        subscribed: person === world.follower,
        isViewer: person === world.worker,
      }),
    );
    expect(listed).toEqual(
      [...inProject].sort(
        (a, b) =>
          a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.key.localeCompare(b.key),
      ),
    );
    expect(listed.map(({ key }) => key)).not.toContain(keyOf(world.manager));
  });

  it('never counts or lists a staff member who isn’t in the project, a subscription left from before included', async () => {
    // A row from before the rule, or one that tidying missed: it never counts.
    await storeTaskParticipant(db, taskId, world.manager.id, 'subscriber');
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');

    expect(
      (await loadSubscribers(db, { id: taskId, projectId: world.project.id })).map(({ id }) => id),
    ).toEqual([world.follower.id]);
    const listed = await listTaskSubscribable(ctx, world.worker, ref);
    expect(listed.map(({ key }) => key)).not.toContain(keyOf(world.manager));
    expect(listed.filter(({ subscribed }) => subscribed).map(({ key }) => key)).toEqual([
      keyOf(world.follower),
    ]);
  });

  it('refuses whoever may only change their own subscription', async () => {
    await expect(listTaskSubscribable(ctx, world.watcher, ref)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(listTaskSubscribable(ctx, world.manager, ref)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(listTaskSubscribable(ctx, world.outsider, ref)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
