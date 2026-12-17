/**
 * @file Integration tests for taking people off tasks once they lost their
 * place there (decision 0088), through every change that can take it away,
 * in that change's transaction: a company's access removed or set to
 * Follow, a staff member taken off a project (the lead's change moves
 * nobody), a staff role changed or ended, a membership changed or removed,
 * a company deactivated, an account deactivated or deleted. Someone in the
 * project another way keeps their place, tasks of other projects aren't
 * touched, and mentions stay.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { membership, taskMention, taskParticipant, user } from '@/db/schema';
import type { CompanyRole } from '@/lib/authz/roles';
import type { TaskParticipantRole } from '@/lib/tasks';

import {
  addMember,
  memberActor,
  staffActor,
  staffMemberOf,
  storeCompanyAccess,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { setCompanyActive } from '../people/companies';
import { changeMemberRole, removeMember } from '../people/members';
import { changeStaffRole, removeFromStaff } from '../people/staff';
import { deactivateUser, deleteUser } from '../people/user-admin';
import {
  changeCompanyLevel,
  removeCompanyAccess,
  removeProjectMember,
  setProjectLead,
} from '../projects';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';
import tidyTaskPeople from './tidy-people';

let world: TaskProject;
let admin: Actor;
let taskId: string;

/**
 * Puts someone on the world's task in each role given.
 *
 * @param actor - The person.
 * @param roles - Their roles there.
 */
async function putOn(actor: Actor, roles: TaskParticipantRole[]): Promise<void> {
  await Promise.all(roles.map((role) => storeTaskParticipant(db, taskId, actor.id, role)));
}

beforeEach(async () => {
  world = await storeTaskProject();
  admin = await staffActor(db, 'platform_admin');
  taskId = (await storeTask(db, world.project.id)).id;
  await putOn(world.worker, ['assignee', 'subscriber']);
  await putOn(world.staff, ['assignee', 'subscriber']);
  await putOn(world.follower, ['subscriber']);
  await putOn(world.watcher, ['subscriber']);
  await putOn(world.finance, ['subscriber']);
  // Reads every project as a Manager, without being in this one.
  await putOn(world.manager, ['subscriber']);
});

/**
 * Who's on a task, each role of each person.
 *
 * @param id - The task; the world's when left out.
 * @returns `role:userId`, sorted.
 */
async function onTask(id = taskId): Promise<string[]> {
  const rows = await db
    .select({ role: taskParticipant.role, userId: taskParticipant.userId })
    .from(taskParticipant)
    .where(eq(taskParticipant.taskId, id));
  return rows.map(({ role, userId }) => `${role}:${userId}`).sort();
}

/**
 * Who's on the world's task now, without some of its people's roles.
 *
 * @param gone - The people and the roles they no longer have.
 * @returns `role:userId`, sorted, as {@link onTask} gives them.
 */
function everyoneBut(gone: [Actor, TaskParticipantRole[]][]): string[] {
  const all: [Actor, TaskParticipantRole[]][] = [
    [world.worker, ['assignee', 'subscriber']],
    [world.staff, ['assignee', 'subscriber']],
    [world.follower, ['subscriber']],
    [world.watcher, ['subscriber']],
    [world.finance, ['subscriber']],
    [world.manager, ['subscriber']],
  ];
  return all
    .flatMap(([person, roles]) => {
      const lost = gone.find(([who]) => who === person)?.[1] ?? [];
      return roles.filter((role) => !lost.includes(role)).map((role) => `${role}:${person.id}`);
    })
    .sort();
}

/**
 * The ID of someone's membership of a company.
 *
 * @param actor - The person.
 * @param companyId - The company.
 * @returns The membership's ID.
 */
async function membershipOf(actor: Actor, companyId: string): Promise<string> {
  const [found] = await db
    .select({ id: membership.id })
    .from(membership)
    .where(and(eq(membership.userId, actor.id), eq(membership.companyId, companyId)));
  return found?.id ?? '';
}

describe('a change to who is in a project', () => {
  it("takes a company's people off the tasks once its access is gone, unless they're in it another way", async () => {
    // Also at the company with Work access, as its Watcher: they still read the project.
    const both = await memberActor(db, world.followCompanyId, 'client');
    await addMember(db, world.workCompanyId, both.id, 'watcher');
    await putOn(both, ['subscriber']);
    // The company also has access to another project, whose tasks stay as they are.
    const other = await storeTaskProject();
    await storeCompanyAccess(db, other.project.id, world.followCompanyId, 'follow');
    const otherTask = (await storeTask(db, other.project.id)).id;
    await storeTaskParticipant(db, otherTask, world.follower.id, 'subscriber');

    await removeCompanyAccess(ctx, admin, { project: world.key, company: world.followCompanyId });

    expect(await onTask()).toEqual(
      [...everyoneBut([[world.follower, ['subscriber']]]), `subscriber:${both.id}`].sort(),
    );
    expect(await onTask(otherTask)).toEqual([`subscriber:${world.follower.id}`]);
  });

  it('takes the people of a company set to Follow off the tasks they were assigned, and keeps them subscribed', async () => {
    await changeCompanyLevel(ctx, admin, {
      project: world.key,
      company: world.workCompanyId,
      level: 'follow',
    });
    expect(await onTask()).toEqual(everyoneBut([[world.worker, ['assignee']]]));
  });

  it('takes a staff member taken off the project off its tasks, and a Manager only off their assignments', async () => {
    const manager = await staffMemberOf(db, world.project.id, 'manager');
    await putOn(manager, ['assignee', 'subscriber']);

    await removeProjectMember(ctx, admin, { project: world.key, user: world.staff.id });
    await removeProjectMember(ctx, admin, { project: world.key, user: manager.id });

    expect(await onTask()).toEqual(
      [
        ...everyoneBut([[world.staff, ['assignee', 'subscriber']]]),
        // A Manager reads every project, without working on one they're not in.
        `subscriber:${manager.id}`,
      ].sort(),
    );
  });

  it('moves nobody when the lead changes', async () => {
    await setProjectLead(ctx, admin, { project: world.key, lead: world.staff.id });
    await setProjectLead(ctx, admin, { project: world.key, lead: world.worker.id });
    await setProjectLead(ctx, admin, { project: world.key, lead: '' });
    expect(await onTask()).toEqual(everyoneBut([]));
  });
});

describe("a change to someone's roles or account", () => {
  it('takes someone whose staff role no longer works off their assignments, and someone off the staff off every task', async () => {
    await changeStaffRole(ctx, admin, { userId: world.staff.id, role: 'finance' });
    await removeFromStaff(ctx, admin, world.finance.id);
    // A Manager made Support no longer reads a project they're not in.
    await changeStaffRole(ctx, admin, { userId: world.manager.id, role: 'support' });

    expect(await onTask()).toEqual(
      everyoneBut([
        [world.staff, ['assignee']],
        [world.finance, ['subscriber']],
        [world.manager, ['subscriber']],
      ]),
    );
  });

  it("takes someone made their company's Watcher off their assignments, and someone removed off every task", async () => {
    await changeMemberRole(ctx, admin, {
      companyId: world.workCompanyId,
      membershipId: await membershipOf(world.worker, world.workCompanyId),
      role: 'watcher' satisfies CompanyRole,
    });
    await removeMember(ctx, admin, {
      companyId: world.followCompanyId,
      membershipId: await membershipOf(world.follower, world.followCompanyId),
    });

    expect(await onTask()).toEqual(
      everyoneBut([
        [world.worker, ['assignee']],
        [world.follower, ['subscriber']],
      ]),
    );
  });

  it("takes a deactivated company's people off its projects' tasks", async () => {
    await setCompanyActive(ctx, admin, { companyId: world.workCompanyId, active: false });
    expect(await onTask()).toEqual(
      everyoneBut([
        [world.worker, ['assignee', 'subscriber']],
        [world.watcher, ['subscriber']],
      ]),
    );
  });

  it('takes a deactivated or deleted account off every task, and keeps the mentions of them', async () => {
    await db.insert(taskMention).values([
      { taskId, userId: world.worker.id },
      { taskId, userId: world.follower.id },
    ]);

    await deactivateUser(ctx, admin, world.worker.id);
    await deleteUser(ctx, admin, world.follower.id, world.follower.email);

    expect(await onTask()).toEqual(
      everyoneBut([
        [world.worker, ['assignee', 'subscriber']],
        [world.follower, ['subscriber']],
      ]),
    );
    const mentions = await db
      .select({ userId: taskMention.userId })
      .from(taskMention)
      .where(eq(taskMention.taskId, taskId));
    // The deleted account's mention names nobody now; it's still part of the text.
    expect(mentions.map(({ userId }) => userId).sort()).toEqual([null, world.worker.id].sort());
  });
});

describe('tidyTaskPeople', () => {
  it('keeps everyone who still holds their place, and removes nothing twice', async () => {
    const removed = await db.transaction(async (tx) => [
      await tidyTaskPeople(tx, { userId: world.worker.id }),
      await tidyTaskPeople(tx, { companyId: world.workCompanyId, projectId: world.project.id }),
    ]);
    expect(removed).toEqual([0, 0]);
    expect(await onTask()).toEqual(everyoneBut([]));

    // Rows that no longer hold, from before a change that tidied (made directly here).
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, world.watcher.id));
    expect(
      await db.transaction(async (tx) => tidyTaskPeople(tx, { companyId: world.workCompanyId })),
    ).toBe(1);
    expect(await onTask()).toEqual(everyoneBut([[world.watcher, ['subscriber']]]));
  });
});
