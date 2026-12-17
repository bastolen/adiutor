/**
 * @file Integration tests for assigning a task (decision 0088): people are
 * named by their key in the project, assigning subscribes them and leaves an
 * entry per person, removing works also for someone who stopped working on
 * the project, two people assigning the same colleague at once both get it,
 * once, whom it removes is locked before the task (so a change of their
 * access that tidies their places takes turns with it), nothing is recorded
 * for a change that changes nothing; who may assign (whoever works on the
 * project) and who may be assigned (whoever works on it now), an archived
 * project, signing in as someone, the limits; and the list the dialog shows,
 * by name, the lead among the others, without a user ID.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectCompany, task, taskEntry, taskParticipant, user } from '@/db/schema';

import {
  atTheSameMoment,
  fillRateLimitBucket,
  inSequence,
  memberActor,
  signedInAs,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { lockProjectForChange } from '../projects';
import { RATE_LIMITS } from '../rate-limit';
import { changeTaskAssignees, listAssignable, MAX_TASK_PEOPLE_CHANGES } from './assignees';
import personKey from './person-key';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';
import tidyTaskPeople from './tidy-people';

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
 * How changing the assignees ends for someone.
 *
 * @param actor - Who changes them.
 * @param add - Whom they assign.
 * @param remove - Whom they remove.
 * @returns `done`, or the service error's code and message.
 */
async function tryAssign(actor: Actor, add: Actor[] = [], remove: Actor[] = []): Promise<string> {
  try {
    await changeTaskAssignees(ctx, actor, {
      task: ref,
      add: add.map(keyOf),
      remove: remove.map(keyOf),
    });
    return 'done';
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

/**
 * The people on the task, as `role:userId`, sorted.
 *
 * @returns Them.
 */
async function onTask(): Promise<string[]> {
  const rows = await db
    .select({ userId: taskParticipant.userId, role: taskParticipant.role })
    .from(taskParticipant)
    .where(eq(taskParticipant.taskId, taskId));
  return rows.map(({ userId, role }) => `${role}:${userId}`).sort();
}

/**
 * The task's `assignees` entries, in order.
 *
 * @returns Who made each, who it's about and what happened.
 */
async function assignmentEntries() {
  return db
    .select({ authorId: taskEntry.authorId, personId: taskEntry.personId, to: taskEntry.toValue })
    .from(taskEntry)
    .where(and(eq(taskEntry.taskId, taskId), eq(taskEntry.kind, 'assignees')))
    .orderBy(taskEntry.id);
}

/**
 * Lowers or raises a company's level in the world's project.
 *
 * @param companyId - The company.
 * @param level - Its new level.
 */
async function setLevel(companyId: string, level: 'follow' | 'work'): Promise<void> {
  await db
    .update(projectCompany)
    .set({ level })
    .where(
      and(eq(projectCompany.projectId, world.project.id), eq(projectCompany.companyId, companyId)),
    );
}

describe('changeTaskAssignees', () => {
  it('assigns people by their key, subscribes them and says so in the history', async () => {
    expect(
      await changeTaskAssignees(ctx, world.staff, {
        task: ref,
        add: [keyOf(world.worker), keyOf(world.staff)],
        remove: [],
      }),
    ).toEqual({ added: 2, removed: 0 });

    expect(await onTask()).toEqual(
      [
        `assignee:${world.worker.id}`,
        `assignee:${world.staff.id}`,
        `subscriber:${world.worker.id}`,
        `subscriber:${world.staff.id}`,
      ].sort(),
    );
    const entries = await assignmentEntries();
    expect(entries).toHaveLength(2);
    expect(entries.map(({ personId }) => personId).sort()).toEqual(
      [world.worker.id, world.staff.id].sort(),
    );
    entries.forEach((entry) => {
      expect(entry).toMatchObject({ authorId: world.staff.id, to: 'assigned' });
    });
    const moments = await db
      .select({ at: taskEntry.createdAt })
      .from(taskEntry)
      .where(eq(taskEntry.taskId, taskId));
    const [after] = await db.select().from(task).where(eq(task.id, taskId));
    expect(after?.lastActivityAt).toEqual(
      new Date(Math.max(...moments.map(({ at }) => at.getTime()))),
    );
  });

  it('removes people, also one who stopped working on the project, and adds someone in both lists', async () => {
    await storeTaskParticipant(db, taskId, world.worker.id, 'assignee');
    await storeTaskParticipant(db, taskId, world.staff.id, 'assignee');
    await setLevel(world.workCompanyId, 'follow');

    expect(
      await changeTaskAssignees(ctx, world.staff, {
        task: ref,
        add: [],
        remove: [keyOf(world.worker), keyOf(world.staff)],
      }),
    ).toEqual({ added: 0, removed: 2 });
    expect(await onTask()).toEqual([]);
    expect((await assignmentEntries()).map(({ to }) => to)).toEqual(['unassigned', 'unassigned']);

    expect(
      await changeTaskAssignees(ctx, world.staff, {
        task: ref,
        add: [keyOf(world.staff)],
        remove: [keyOf(world.staff)],
      }),
    ).toEqual({ added: 1, removed: 0 });
  });

  it('gives two people who assign the same colleague at once what they asked for, once', async () => {
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // The first assignment, holding the task's row until the second waits for it.
        await lockProjectForChange(tx, world.staff, world.project.id, 'project:work', {
          throughCompanies: true,
          projectLock: 'share',
        });
        await tx.select().from(task).where(eq(task.id, taskId)).for('no key update');
        await tx
          .insert(taskParticipant)
          .values({ taskId, userId: world.worker.id, role: 'assignee' });
        await tx.insert(taskEntry).values({
          taskId,
          kind: 'assignees',
          authorId: world.staff.id,
          personId: world.worker.id,
          toValue: 'assigned',
        });
      },
      () =>
        changeTaskAssignees(ctx, world.worker, {
          task: ref,
          add: [keyOf(world.worker)],
          remove: [],
        }),
    );
    expect(second).toEqual({ status: 'fulfilled', value: { added: 0, removed: 0 } });
    expect(await onTask()).toEqual([`assignee:${world.worker.id}`]);
    expect(await assignmentEntries()).toHaveLength(1);
  });

  it('locks whom it removes first, so a change of their access that tidies their places takes turns', async () => {
    await storeTaskParticipant(db, taskId, world.staff.id, 'assignee');
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // A staff role change, as `setStaffRole` makes it: the person's row first, ...
        await tx.select().from(user).where(eq(user.id, world.staff.id)).for('update');
        await tx.update(user).set({ platformRole: 'finance' }).where(eq(user.id, world.staff.id));
      },
      () =>
        changeTaskAssignees(ctx, world.worker, {
          task: ref,
          add: [],
          remove: [keyOf(world.staff)],
        }),
      // ... then their places on tasks, while the removal waits for it. Had the removal taken the
      // person's row only for its entry, after their place, the two would deadlock here.
      async (tx) => {
        await tidyTaskPeople(tx, { userId: world.staff.id });
      },
    );
    // Finance doesn't work on the project, so the role change took the assignment already.
    expect(second).toEqual({ status: 'fulfilled', value: { added: 0, removed: 0 } });
    expect(await onTask()).toEqual([]);
    expect(await assignmentEntries()).toEqual([]);
  });

  it('changes nothing for someone assigned already or not assigned, and records nothing', async () => {
    await storeTaskParticipant(db, taskId, world.staff.id, 'assignee');
    const [before] = await db.select().from(task).where(eq(task.id, taskId));

    expect(
      await changeTaskAssignees(ctx, world.staff, {
        task: ref,
        add: [keyOf(world.staff)],
        remove: [keyOf(world.worker), 'k'.repeat(22)],
      }),
    ).toEqual({ added: 0, removed: 0 });

    expect(await assignmentEntries()).toEqual([]);
    const [after] = await db.select().from(task).where(eq(task.id, taskId));
    expect(after?.lastActivityAt).toEqual(before?.lastActivityAt);
  });

  it('lets whoever works on the project assign, and nobody else', async () => {
    expect(await tryAssign(world.worker)).toBe('done');
    expect(await tryAssign(world.staff)).toBe('done');
    expect(await tryAssign(world.watcher)).toBe('forbidden: errors.forbidden');
    expect(await tryAssign(world.follower)).toBe('forbidden: errors.forbidden');
    expect(await tryAssign(world.finance)).toBe('forbidden: errors.forbidden');
    expect(await tryAssign(world.manager)).toBe('forbidden: errors.forbidden');
    expect(await tryAssign(world.otherStaff)).toBe('not_found: errors.notFound');
    expect(await tryAssign(world.outsider)).toBe('not_found: errors.notFound');
  });

  it('assigns only whoever works on the project now', async () => {
    const notAssignable = 'invalid: errors.tasks.notAssignable';
    const companyAdmin = await memberActor(db, world.workCompanyId, 'admin');
    expect(await tryAssign(world.worker, [companyAdmin])).toBe('done');
    const others = [
      world.watcher,
      world.follower,
      world.finance,
      world.manager,
      world.otherStaff,
      world.outsider,
    ];
    expect(await inSequence(others, (person) => tryAssign(world.staff, [person]))).toEqual(
      others.map(() => notAssignable),
    );

    // A key from another project stands for nobody here.
    const other = await storeTaskProject();
    await expect(
      changeTaskAssignees(ctx, world.staff, {
        task: ref,
        add: [personKey(other.project.id, world.staff.id)],
        remove: [],
      }),
    ).rejects.toMatchObject({ key: 'errors.tasks.notAssignable' });

    // Nor once their company works on the project no longer, or their account is deactivated.
    await setLevel(world.workCompanyId, 'follow');
    expect(await tryAssign(world.staff, [world.worker])).toBe(notAssignable);
    await setLevel(world.workCompanyId, 'work');
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, world.staff.id));
    expect(await tryAssign(world.worker, [world.staff])).toBe(notAssignable);
  });

  it('refuses an archived project, signing in as someone, too many keys and too many changes', async () => {
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await tryAssign(world.staff, [world.staff])).toBe('invalid: errors.projects.archived');
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));

    expect(await tryAssign(signedInAs(world.worker, world.manager), [world.worker])).toMatch(
      /^signed_in_as/,
    );
    await expect(
      changeTaskAssignees(ctx, world.staff, {
        task: ref,
        add: Array.from({ length: MAX_TASK_PEOPLE_CHANGES + 1 }, (_, n) => `key${n}`),
        remove: [],
      }),
    ).rejects.toBeInstanceOf(ZodError);

    await fillRateLimitBucket(
      db,
      `task-change:user:${world.staff.id}`,
      RATE_LIMITS.taskChangesPerUser.limit,
    );
    expect(await tryAssign(world.staff, [world.staff])).toBe(
      'rate_limited: errors.tooManyAttempts',
    );
    expect(await onTask()).toEqual([]);
  });
});

describe('listAssignable', () => {
  it('lists who works on the project by key and name, the lead among them, with whether they are assigned', async () => {
    const companyAdmin = await memberActor(db, world.workCompanyId, 'admin');
    const names: [Actor, string][] = [
      [world.staff, 'Ann Support'],
      [companyAdmin, 'Bob Admin'],
      [world.worker, 'Zoe Client'],
    ];
    await inSequence(names, ([person, name]) =>
      db.update(user).set({ name }).where(eq(user.id, person.id)),
    );
    await db
      .update(project)
      .set({ leadId: world.worker.id })
      .where(eq(project.id, world.project.id));
    await storeTaskParticipant(db, taskId, world.staff.id, 'assignee');

    // Leading the project puts nobody first: everyone is in the order of their names.
    expect(await listAssignable(ctx, world.staff, ref)).toEqual([
      {
        key: keyOf(world.staff),
        name: 'Ann Support',
        staff: true,
        assigned: true,
        isViewer: true,
      },
      {
        key: keyOf(companyAdmin),
        name: 'Bob Admin',
        staff: false,
        assigned: false,
        isViewer: false,
      },
      {
        key: keyOf(world.worker),
        name: 'Zoe Client',
        staff: false,
        assigned: false,
        isViewer: false,
      },
    ]);
  });

  it('refuses whoever may not assign, and finds no task for whoever may not see it', async () => {
    await expect(listAssignable(ctx, world.follower, ref)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(listAssignable(ctx, world.manager, ref)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(listAssignable(ctx, world.outsider, ref)).rejects.toMatchObject({
      code: 'not_found',
    });
    // Reading it is allowed while signed in as someone, with their rights.
    expect(await listAssignable(ctx, signedInAs(world.worker, world.manager), ref)).toHaveLength(2);
  });

  it('gives each person a key of their own in each project, which is never their ID', async () => {
    const other = await storeTaskProject();
    const key = personKey(world.project.id, world.staff.id);
    expect(key).not.toBe(personKey(other.project.id, world.staff.id));
    expect(key).not.toBe(personKey(world.project.id, world.worker.id));
    expect(key).not.toContain(world.staff.id);
    expect(key).toBe(personKey(world.project.id, world.staff.id));
  });
});
