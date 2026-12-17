/**
 * @file Integration tests for My tasks (decision 0088): the tasks assigned
 * to the reader across the projects they work on now, from every side (a
 * company's worker, a staff member, someone who only follows or reads), an
 * assignment that no longer counts (Follow, Watcher, off the project, a
 * deactivated company or account, an archived project), the filters, the
 * sorts ending with the task's ID, pages, the search by a number with a
 * project's key or without, by title and by what's written, the projects of
 * the filter, whether someone gets My tasks and their count of open tasks,
 * signing in as someone, and projects turned off.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  membership,
  project,
  projectCompany,
  projectMember,
  task,
  taskParticipant,
  user,
} from '@/db/schema';
import { todayIn } from '@/lib/calendar';

import {
  deactivateCompany,
  saveSettings,
  signedInAs,
  storeCompanyAccess,
  storeProject,
  storeProjectMember,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import type { ProjectRow } from '../projects';
import {
  countMyOpenTasks,
  type ListMyTasksOptions,
  listMyTaskProjects,
  listMyTasks,
  showsMyTasks,
} from './my-tasks';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

/** The time zone the tests read "today" in. */
const ZONE = 'UTC';

/** The world's project ("Website"), with a reader of every kind. */
let world: TaskProject;

/** A second project ("Apps"), where the world's Work company works too and its staff member is on. */
let second: ProjectRow;

beforeEach(async () => {
  world = await storeTaskProject();
  await db.update(project).set({ name: 'Website' }).where(eq(project.id, world.project.id));
  second = await storeProject(db, { name: 'Apps' });
  await storeCompanyAccess(db, second.id, world.workCompanyId, 'work');
  await storeProjectMember(db, second.id, world.staff.id);
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Stores a task assigned to someone.
 *
 * @param projectId - Its project.
 * @param assignee - Who it's assigned to.
 * @param values - What differs from a "Replace the hero image" task to do.
 * @returns The task's ID.
 */
async function assigned(
  projectId: string,
  assignee: Actor,
  values: Parameters<typeof storeTask>[2] = {},
): Promise<string> {
  const stored = await storeTask(db, projectId, values);
  await storeTaskParticipant(db, stored.id, assignee.id, 'assignee');
  return stored.id;
}

/**
 * The references someone's My tasks shows.
 *
 * @param actor - The reader.
 * @param options - What differs from the defaults.
 * @returns The references, in order.
 */
async function listed(actor: Actor, options: Partial<ListMyTasksOptions> = {}): Promise<string[]> {
  const page = await listMyTasks(ctx, actor, { timeZone: ZONE, ...options });
  return page.items.map(({ reference }) => reference);
}

/**
 * A day some days from today, in the tests' zone.
 *
 * @param days - How many days on (negative for before).
 * @returns The day, `YYYY-MM-DD`.
 */
function dayFromToday(days: number): string {
  const today = new Date(`${todayIn(ZONE)}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() + days);
  return today.toISOString().slice(0, 10);
}

describe('listMyTasks', () => {
  it('lists the tasks assigned to the reader across their projects, with each one’s project', async () => {
    const w = world.key;
    const a = second.key;
    await assigned(world.project.id, world.worker, { lastActivityAt: new Date('2026-12-01') });
    // Assigned to someone else, and one the worker only follows.
    await assigned(world.project.id, world.staff, { lastActivityAt: new Date('2026-12-05') });
    const followed = await storeTask(db, world.project.id);
    await storeTaskParticipant(db, followed.id, world.worker.id, 'subscriber');
    await assigned(second.id, world.worker, { lastActivityAt: new Date('2026-12-03') });
    // A project the worker's company has no access to: the row is there, but it doesn't count.
    const elsewhere = await storeProject(db, {});
    await assigned(elsewhere.id, world.worker);

    const page = await listMyTasks(ctx, world.worker, { timeZone: ZONE });
    expect(page).toMatchObject({ total: 2, page: 1, size: 25 });
    expect(
      page.items.map(({ reference, project: { key, name } }) => [reference, key, name]),
    ).toEqual([
      [`${a}-1`, a, 'Apps'],
      [`${w}-1`, w, 'Website'],
    ]);
    expect(page.items[0]).toMatchObject({ title: 'Replace the hero image', found: null });
    // A staff member's own, in each project they're on.
    await assigned(second.id, world.staff);
    expect(await listed(world.staff)).toEqual([`${a}-2`, `${w}-2`]);
    // Nothing is assigned to the others.
    expect(await listed(world.follower)).toEqual([]);
    expect(await listed(world.manager)).toEqual([]);
    expect(await listed(world.outsider)).toEqual([]);
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      'their company is set to Follow',
      () =>
        db
          .update(projectCompany)
          .set({ level: 'follow' })
          .where(eq(projectCompany.companyId, world.workCompanyId)),
    ],
    [
      'their company loses its access',
      () => db.delete(projectCompany).where(eq(projectCompany.companyId, world.workCompanyId)),
    ],
    [
      'they become a Watcher',
      () =>
        db
          .update(membership)
          .set({ role: 'watcher' })
          .where(eq(membership.userId, world.worker.id)),
    ],
    ['their company is deactivated', () => deactivateCompany(db, world.workCompanyId)],
    [
      'their account is deactivated',
      () => db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, world.worker.id)),
    ],
    ['the projects are archived', () => db.update(project).set({ archivedAt: new Date() })],
  ])('leaves out a company worker’s assignments once %s', async (_name, change) => {
    await assigned(world.project.id, world.worker);
    await assigned(second.id, world.worker);
    expect(await listed(world.worker)).toHaveLength(2);

    await change();
    // The rows are still there: the reader's own actor, read before the change, is all it takes.
    expect(await listed(world.worker, { status: 'all' })).toEqual([]);
    expect(await countMyOpenTasks(ctx, world.worker)).toBeNull();
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      'they’re taken off the project',
      () => db.delete(projectMember).where(eq(projectMember.userId, world.staff.id)),
    ],
    [
      'they move to Finance, who follow',
      () => db.update(user).set({ platformRole: 'finance' }).where(eq(user.id, world.staff.id)),
    ],
    [
      'they leave the staff',
      () => db.update(user).set({ platformRole: null }).where(eq(user.id, world.staff.id)),
    ],
  ])('leaves out a staff member’s assignments once %s', async (_name, change) => {
    await assigned(world.project.id, world.staff);
    expect(await listed(world.staff)).toHaveLength(1);

    await change();
    expect(await listed(world.staff, { status: 'all' })).toEqual([]);
  });

  it('narrows by status, due date and project', async () => {
    // One "today" for the test and the service, also when a run crosses midnight.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
    const w = world.key;
    const a = second.key;
    await assigned(world.project.id, world.worker, {
      dueOn: dayFromToday(-1),
      lastActivityAt: new Date('2026-12-01'),
    });
    await assigned(world.project.id, world.worker, {
      status: 'in_review',
      dueOn: dayFromToday(3),
      lastActivityAt: new Date('2026-12-02'),
    });
    await assigned(world.project.id, world.worker, {
      status: 'done',
      dueOn: dayFromToday(-5),
      lastActivityAt: new Date('2026-12-03'),
    });
    await assigned(second.id, world.worker, {
      status: 'cancelled',
      lastActivityAt: new Date('2026-12-04'),
    });
    await assigned(second.id, world.worker, { lastActivityAt: new Date('2026-12-05') });

    expect(await listed(world.worker)).toEqual([`${a}-2`, `${w}-2`, `${w}-1`]);
    expect(await listed(world.worker, { status: 'done' })).toEqual([`${w}-3`]);
    expect(await listed(world.worker, { status: 'cancelled' })).toEqual([`${a}-1`]);
    expect(await listed(world.worker, { status: 'in_review' })).toEqual([`${w}-2`]);
    expect(await listed(world.worker, { status: 'all' })).toEqual([
      `${a}-2`,
      `${a}-1`,
      `${w}-3`,
      `${w}-2`,
      `${w}-1`,
    ]);
    expect(await listed(world.worker, { status: 'nonsense', dir: 'asc' })).toEqual([
      `${w}-1`,
      `${w}-2`,
      `${a}-2`,
    ]);
    // A closed task is never overdue or due soon.
    expect(await listed(world.worker, { due: 'overdue', status: 'all' })).toEqual([`${w}-1`]);
    expect(await listed(world.worker, { due: 'week' })).toEqual([`${w}-2`]);
    expect(await listed(world.worker, { due: 'none' })).toEqual([`${a}-2`]);
    expect(await listed(world.worker, { due: 'later' })).toHaveLength(3);
    expect(await listed(world.worker, { project: a, status: 'all' })).toEqual([`${a}-2`, `${a}-1`]);
    // A key that names none of the reader's projects matches no task.
    const elsewhere = await storeProject(db, {});
    expect(await listed(world.worker, { project: elsewhere.key })).toEqual([]);
  });

  it('sorts like a project’s Tasks table, each sort ending with the task’s ID', async () => {
    const w = world.key;
    const a = second.key;
    const same = new Date('2026-12-01');
    await assigned(world.project.id, world.worker, {
      priority: 'low',
      dueOn: '2027-01-10',
      createdAt: new Date('2026-11-01'),
      lastActivityAt: same,
    });
    await assigned(second.id, world.worker, {
      priority: 'high',
      createdAt: new Date('2026-11-03'),
      lastActivityAt: same,
    });
    await assigned(world.project.id, world.worker, {
      priority: 'high',
      dueOn: '2027-01-05',
      createdAt: new Date('2026-11-02'),
      lastActivityAt: same,
    });

    // The same last activity: by ID, the latest first.
    expect(await listed(world.worker)).toEqual([`${w}-2`, `${a}-1`, `${w}-1`]);
    expect(await listed(world.worker, { sort: 'created', dir: 'asc' })).toEqual([
      `${w}-1`,
      `${w}-2`,
      `${a}-1`,
    ]);
    expect(await listed(world.worker, { sort: 'priority' })).toEqual([
      `${w}-2`,
      `${a}-1`,
      `${w}-1`,
    ]);
    // The soonest first, a task without a due date last either way.
    expect(await listed(world.worker, { sort: 'due' })).toEqual([`${w}-2`, `${w}-1`, `${a}-1`]);
    expect(await listed(world.worker, { sort: 'due', dir: 'desc' })).toEqual([
      `${w}-1`,
      `${w}-2`,
      `${a}-1`,
    ]);
  });

  it('pages the tasks', async () => {
    const stored = await db
      .insert(task)
      .values(
        Array.from({ length: 27 }, (_, index) => ({
          projectId: world.project.id,
          number: index + 1,
          title: `Task ${index + 1}`,
          lastActivityAt: new Date(Date.UTC(2026, 11, 1, 0, index)),
        })),
      )
      .returning({ id: task.id });
    await db.insert(taskParticipant).values(
      stored.map(({ id }) => ({
        taskId: id,
        userId: world.worker.id,
        role: 'assignee' as const,
      })),
    );
    const page = await listMyTasks(ctx, world.worker, { timeZone: ZONE, page: 2 });
    expect(page).toMatchObject({ total: 27, page: 2, size: 25 });
    expect(page.items.map(({ reference }) => reference)).toEqual([
      `${world.key}-2`,
      `${world.key}-1`,
    ]);
  });

  it('finds a task by its number with a project’s key or without, by its title and by what’s written', async () => {
    const w = world.key;
    const a = second.key;
    await assigned(world.project.id, world.worker, { title: 'Replace the hero image' });
    await assigned(world.project.id, world.worker, {
      title: 'Cookie banner copy',
      description: 'Use the **legal** text from the shared folder.',
    });
    const third = await assigned(second.id, world.worker, { title: 'Footer links' });
    await storeTaskEntry(db, third, {
      body: 'Legal asked for the imprint link first.',
      authorId: world.follower.id,
    });
    await assigned(second.id, world.worker, { title: 'Store listing for 12 languages' });

    expect(await listed(world.worker, { search: `${w.toLowerCase()}-2` })).toEqual([`${w}-2`]);
    expect(await listed(world.worker, { search: `${a} 1` })).toEqual([`${a}-1`]);
    // "#" names a number in any project, and bare digits are words too.
    expect(await listed(world.worker, { search: '#1', sort: 'created', dir: 'asc' })).toEqual([
      `${w}-1`,
      `${a}-1`,
    ]);
    expect(await listed(world.worker, { search: '2', sort: 'created', dir: 'asc' })).toEqual([
      `${w}-2`,
      `${a}-2`,
    ]);
    expect(await listed(world.worker, { search: '12' })).toEqual([`${a}-2`]);
    expect(await listed(world.worker, { search: 'hero' })).toEqual([`${w}-1`]);
    // A key that names no project the reader sees is a word like any other.
    expect(await listed(world.worker, { search: 'store 12' })).toEqual([`${a}-2`]);
    const hidden = await storeProject(db, {});
    expect(await listed(world.worker, { search: `${hidden.key}-1` })).toEqual([]);

    const page = await listMyTasks(ctx, world.worker, {
      timeZone: ZONE,
      search: 'legal',
      sort: 'created',
      dir: 'asc',
    });
    expect(page.items.map(({ reference, found }) => [reference, found?.place])).toEqual([
      [`${w}-2`, 'description'],
      [`${a}-1`, 'comment'],
    ]);
    // Someone at a company learns no user ID; the staff do, for the link to the user's page.
    expect(page.items[1]?.found?.author).toMatchObject({ userId: null, staff: false });
    await storeTaskParticipant(db, third, world.staff.id, 'assignee');
    const staffPage = await listMyTasks(ctx, world.staff, { timeZone: ZONE, search: 'legal' });
    expect(staffPage.items[0]?.found?.author).toMatchObject({ userId: world.follower.id });
    expect(
      (await listMyTasks(ctx, world.worker, { timeZone: ZONE, search: 'hero' })).items[0]?.found,
    ).toBeNull();
  });

  it('lists a user’s own while a staff member is signed in as them', async () => {
    await assigned(world.project.id, world.worker);
    expect(await listed(signedInAs(world.worker, world.staff))).toEqual([`${world.key}-1`]);
  });

  it('finds nothing while projects are off', async () => {
    await assigned(world.project.id, world.worker);
    await saveSettings(db, { 'projects.enabled': false });
    await expect(listMyTasks(ctx, world.worker, { timeZone: ZONE })).rejects.toSatisfy(
      (error) => error instanceof ServiceError && error.code === 'not_found',
    );
    await expect(listMyTaskProjects(ctx, world.worker)).rejects.toSatisfy(
      (error) => error instanceof ServiceError && error.code === 'not_found',
    );
    expect(await showsMyTasks(ctx, world.worker)).toBe(false);
    expect(await countMyOpenTasks(ctx, world.worker)).toBeNull();
  });
});

describe('listMyTaskProjects', () => {
  it('lists the projects with tasks assigned to the reader, by name, in any status', async () => {
    await assigned(world.project.id, world.worker, { status: 'done' });
    await assigned(second.id, world.worker);
    await assigned(second.id, world.worker);
    // An archived project, and one where nothing is assigned to them.
    const archived = await storeProject(db, { name: 'Archive', archivedAt: new Date() });
    await storeCompanyAccess(db, archived.id, world.workCompanyId, 'work');
    await assigned(archived.id, world.worker);
    const empty = await storeProject(db, { name: 'Brand' });
    await storeCompanyAccess(db, empty.id, world.workCompanyId, 'work');

    expect(await listMyTaskProjects(ctx, world.worker)).toEqual([
      { key: second.key, name: 'Apps' },
      { key: world.key, name: 'Website' },
    ]);
    expect(await listMyTaskProjects(ctx, world.follower)).toEqual([]);

    // Where their assignments no longer count, the project isn't one either.
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.projectId, second.id));
    expect(await listMyTaskProjects(ctx, world.worker)).toEqual([
      { key: world.key, name: 'Website' },
    ]);
  });
});

describe('showsMyTasks and countMyOpenTasks', () => {
  it('give My tasks to whoever works on a project, with their open tasks', async () => {
    await assigned(world.project.id, world.worker);
    await assigned(second.id, world.worker, { status: 'in_review' });
    await assigned(second.id, world.worker, { status: 'done' });
    await assigned(world.project.id, world.staff, { status: 'cancelled' });

    expect(await showsMyTasks(ctx, world.worker)).toBe(true);
    expect(await countMyOpenTasks(ctx, world.worker)).toBe(2);
    // Working on a project is enough, with nothing open.
    expect(await showsMyTasks(ctx, world.staff)).toBe(true);
    expect(await countMyOpenTasks(ctx, world.staff)).toBe(0);
  });

  it.each<[string, 'watcher' | 'follower' | 'finance' | 'manager' | 'otherStaff' | 'outsider']>([
    ['a Watcher', 'watcher'],
    ['someone at a company that follows', 'follower'],
    ['Finance on the project', 'finance'],
    ['a Manager who isn’t on the project', 'manager'],
    ['the staff who aren’t on it', 'otherStaff'],
    ['someone at a company without access', 'outsider'],
  ])('give none to %s, who can’t be assigned anything', async (_name, who) => {
    const actor = world[who];
    expect(await showsMyTasks(ctx, actor)).toBe(false);
    expect(await countMyOpenTasks(ctx, actor)).toBeNull();
  });

  it('give none for an archived project alone, and some to a Manager who’s on one', async () => {
    await db.update(project).set({ archivedAt: new Date() });
    expect(await showsMyTasks(ctx, world.staff)).toBe(false);

    await db.update(project).set({ archivedAt: null }).where(eq(project.id, second.id));
    await storeProjectMember(db, second.id, world.manager.id);
    expect(await showsMyTasks(ctx, world.manager)).toBe(true);
    expect(await countMyOpenTasks(ctx, world.manager)).toBe(0);
  });
});
