/**
 * @file Integration tests for listing a project's tasks (decision 0088): the
 * status, priority, due-date and assignee filters, each sort ending with the task's
 * ID, pages, the search by number, title, description and comment with
 * where it found a task, who each task is assigned to, and a project the
 * reader can't see.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { projectCompany, task, taskTextVersion, user } from '@/db/schema';
import { todayIn } from '@/lib/calendar';

import {
  inSequence,
  storeProject,
  storeTask,
  storeTaskEntry,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import { ServiceError } from '../errors';
import { type ListTasksOptions, listTasks } from './list';
import personKey from './person-key';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

/** The time zone the tests read "today" in. */
const ZONE = 'UTC';

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
});

afterEach(() => {
  vi.useRealTimers();
});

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

/**
 * The references the worker's list shows.
 *
 * @param options - What differs from the defaults.
 * @returns The references, in order.
 */
async function listed(options: Partial<ListTasksOptions> = {}): Promise<string[]> {
  const page = await listTasks(ctx, world.worker, world.key, { timeZone: ZONE, ...options });
  return page.items.map(({ reference }) => reference);
}

describe('listTasks', () => {
  it('lists the open tasks by last activity, and the others by their status filter', async () => {
    await storeTask(db, world.project.id, { lastActivityAt: new Date('2026-12-01') });
    await storeTask(db, world.project.id, {
      status: 'in_review',
      lastActivityAt: new Date('2026-12-03'),
    });
    await storeTask(db, world.project.id, {
      status: 'done',
      lastActivityAt: new Date('2026-12-04'),
    });
    await storeTask(db, world.project.id, {
      status: 'cancelled',
      lastActivityAt: new Date('2026-12-02'),
    });
    const k = world.key;
    expect(await listed()).toEqual([`${k}-2`, `${k}-1`]);
    expect(await listed({ status: 'done' })).toEqual([`${k}-3`]);
    expect(await listed({ status: 'cancelled' })).toEqual([`${k}-4`]);
    expect(await listed({ status: 'in_review' })).toEqual([`${k}-2`]);
    expect(await listed({ status: 'all' })).toEqual([`${k}-3`, `${k}-2`, `${k}-4`, `${k}-1`]);
    expect(await listed({ status: 'nonsense', dir: 'asc' })).toEqual([`${k}-1`, `${k}-2`]);
  });

  it('narrows by priority and due date, and sorts by priority and due date', async () => {
    // One "today" for the test and the service, also when a run crosses midnight.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
    await storeTask(db, world.project.id, { priority: 'low', dueOn: dayFromToday(-1) });
    await storeTask(db, world.project.id, { priority: 'high', dueOn: dayFromToday(0) });
    await storeTask(db, world.project.id, { priority: 'high', dueOn: dayFromToday(7) });
    await storeTask(db, world.project.id, { priority: 'normal', dueOn: dayFromToday(8) });
    await storeTask(db, world.project.id, { priority: 'normal' });
    await storeTask(db, world.project.id, { status: 'done', dueOn: dayFromToday(-3) });
    const k = world.key;
    expect(await listed({ priority: 'high', sort: 'created', dir: 'asc' })).toEqual([
      `${k}-2`,
      `${k}-3`,
    ]);
    expect(await listed({ due: 'overdue', status: 'all' })).toEqual([`${k}-1`]);
    expect(await listed({ due: 'week', sort: 'due' })).toEqual([`${k}-2`, `${k}-3`]);
    expect(await listed({ due: 'none' })).toEqual([`${k}-5`]);
    expect(await listed({ sort: 'due' })).toEqual([
      `${k}-1`,
      `${k}-2`,
      `${k}-3`,
      `${k}-4`,
      `${k}-5`,
    ]);
    expect(await listed({ sort: 'due', dir: 'desc' })).toEqual([
      `${k}-4`,
      `${k}-3`,
      `${k}-2`,
      `${k}-1`,
      `${k}-5`,
    ]);
    // The highest first, and the same priority by ID, the latest first.
    expect(await listed({ sort: 'priority' })).toEqual([
      `${k}-3`,
      `${k}-2`,
      `${k}-5`,
      `${k}-4`,
      `${k}-1`,
    ]);
  });

  it('pages the tasks', async () => {
    await db.insert(task).values(
      Array.from({ length: 27 }, (_, index) => ({
        projectId: world.project.id,
        number: index + 1,
        title: `Task ${index + 1}`,
        lastActivityAt: new Date(Date.UTC(2026, 11, 1, 0, index)),
      })),
    );
    const second = await listTasks(ctx, world.staff, world.key, { timeZone: ZONE, page: 2 });
    expect(second).toMatchObject({ total: 27, page: 2, size: 25 });
    expect(second.items.map(({ reference }) => reference)).toEqual([
      `${world.key}-2`,
      `${world.key}-1`,
    ]);
  });

  it('finds a task by its number, its title or a word in its texts, and says where', async () => {
    await storeTask(db, world.project.id, { title: 'Replace the hero image' });
    await storeTask(db, world.project.id, {
      title: 'Cookie banner copy',
      description: 'Use the **legal** text from the shared folder.',
    });
    const third = await storeTask(db, world.project.id, { title: 'Footer links' });
    await storeTaskEntry(db, third.id, {
      body: 'Legal asked for the imprint link first.',
      authorId: world.follower.id,
    });
    await db
      .insert(taskTextVersion)
      .values({ taskId: third.id, body: 'Mention the newsletter.', bodyFormat: 'markdown' });
    const k = world.key;
    expect(await listed({ search: `${k.toLowerCase()}-2` })).toEqual([`${k}-2`]);
    expect(await listed({ search: '#3' })).toEqual([`${k}-3`]);
    expect(await listed({ search: 'hero' })).toEqual([`${k}-1`]);
    expect(await listed({ search: 'newsletter' })).toEqual([]);
    expect(await listed({ search: 'OTHER-1' })).toEqual([]);

    const page = await listTasks(ctx, world.worker, world.key, {
      timeZone: ZONE,
      search: 'legal',
      sort: 'created',
      dir: 'asc',
    });
    expect(page.items.map(({ reference, found }) => [reference, found?.place])).toEqual([
      [`${k}-2`, 'description'],
      [`${k}-3`, 'comment'],
    ]);
    expect(page.items[0]?.found?.excerpt.some(({ match, text }) => match && text === 'legal')).toBe(
      true,
    );
    expect(page.items[1]?.found?.author).toMatchObject({ userId: null, staff: false });
    expect(
      (await listTasks(ctx, world.worker, world.key, { timeZone: ZONE, search: 'hero' })).items[0]
        ?.found,
    ).toBeNull();
  });

  it('lists who each task is assigned to by name, while they still work on the project', async () => {
    await db.update(user).set({ name: 'Ann Support' }).where(eq(user.id, world.staff.id));
    await db.update(user).set({ name: 'Zoe Client' }).where(eq(user.id, world.worker.id));
    const first = await storeTask(db, world.project.id, { lastActivityAt: new Date('2026-12-01') });
    const second = await storeTask(db, world.project.id, {
      lastActivityAt: new Date('2026-12-02'),
    });
    await inSequence(
      [
        [first.id, world.worker],
        [first.id, world.staff],
        // A Watcher doesn't work on the project: their row doesn't count.
        [first.id, world.watcher],
      ] as const,
      ([taskId, person]) => storeTaskParticipant(db, taskId, person.id, 'assignee'),
    );
    // A subscriber isn't an assignee.
    await storeTaskParticipant(db, second.id, world.follower.id, 'subscriber');

    const forCompany = await listTasks(ctx, world.follower, world.key, { timeZone: ZONE });
    expect(
      forCompany.items.map(({ reference, assignees }) => [
        reference,
        assignees.map(({ name }) => name),
      ]),
    ).toEqual([
      [`${world.key}-2`, []],
      [`${world.key}-1`, ['Ann Support', 'Zoe Client']],
    ]);
    // By name only: no IDs for someone at a company.
    expect(forCompany.items[1]?.assignees.map(({ userId, staff }) => ({ userId, staff }))).toEqual([
      { userId: null, staff: true },
      { userId: null, staff: false },
    ]);

    const forStaff = await listTasks(ctx, world.staff, world.key, { timeZone: ZONE });
    expect(forStaff.items[1]?.assignees).toMatchObject([
      { userId: world.staff.id, isViewer: true },
      { userId: world.worker.id, isViewer: false },
    ]);

    // Lowering the company to Follow takes its people off the list's assignees.
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.companyId, world.workCompanyId));
    expect(
      (await listTasks(ctx, world.follower, world.key, { timeZone: ZONE })).items[1]?.assignees.map(
        ({ name }) => name,
      ),
    ).toEqual(['Ann Support']);
  });

  it('narrows the tasks down to those assigned to the reader, to nobody or to someone by their key', async () => {
    const mine = await storeTask(db, world.project.id, { lastActivityAt: new Date('2026-12-01') });
    const theirs = await storeTask(db, world.project.id, {
      lastActivityAt: new Date('2026-12-02'),
    });
    await storeTask(db, world.project.id, { lastActivityAt: new Date('2026-12-03') });
    const watchers = await storeTask(db, world.project.id, {
      lastActivityAt: new Date('2026-12-04'),
    });
    await inSequence(
      [
        [mine.id, world.worker],
        [theirs.id, world.staff],
        [theirs.id, world.worker],
        // A Watcher doesn't work on the project: a task assigned only to them is nobody's.
        [watchers.id, world.watcher],
      ] as const,
      ([taskId, person]) => storeTaskParticipant(db, taskId, person.id, 'assignee'),
    );
    const k = world.key;
    /**
     * The person's key in the project.
     *
     * @param id - Their user ID.
     * @returns The key.
     */
    const keyOf = (id: string) => personKey(world.project.id, id);
    expect(await listed({ assignee: 'me' })).toEqual([`${k}-2`, `${k}-1`]);
    expect(await listed({ assignee: 'none' })).toEqual([`${k}-4`, `${k}-3`]);
    expect(await listed({ assignee: keyOf(world.staff.id) })).toEqual([`${k}-2`]);
    // With the other filters.
    expect(await listed({ assignee: 'me', search: `${k}-1` })).toEqual([`${k}-1`]);
    // A key the menu doesn't offer (nobody a task is assigned to, the reader's own, whom "Me"
    // stands for), or anything else, is no filter.
    const everyTask = [`${k}-4`, `${k}-3`, `${k}-2`, `${k}-1`];
    expect(await listed({ assignee: keyOf(world.worker.id) })).toEqual(everyTask);
    expect(await listed({ assignee: keyOf(world.watcher.id) })).toEqual(everyTask);
    expect(await listed({ assignee: keyOf(world.follower.id) })).toEqual(everyTask);
    expect(await listed({ assignee: 'x'.repeat(500) })).toEqual(everyTask);

    // Someone who stops working on the project counts no longer, whatever their rows say.
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.companyId, world.workCompanyId));
    expect(await listed({ assignee: 'none' })).toEqual([`${k}-4`, `${k}-3`, `${k}-1`]);
    // Nor is "Me" a filter for someone who may no longer be assigned.
    expect(await listed({ assignee: 'me' })).toEqual(everyTask);
  });

  it("lists only the project's own tasks, and finds no project the reader can't see", async () => {
    const other = await storeProject(db, {});
    await storeTask(db, other.id);
    expect(await listed()).toEqual([]);
    await expect(listTasks(ctx, world.outsider, world.key, { timeZone: ZONE })).rejects.toSatisfy(
      (error) => error instanceof ServiceError && error.code === 'not_found',
    );
  });
});
