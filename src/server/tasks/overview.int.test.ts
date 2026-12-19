/**
 * @file Integration tests for a project's overview (decision 0094): the
 * tasks in each status, subtasks among them; the open tasks overdue in the
 * reader's time zone, closed ones never, the ones overdue longest first and
 * at most `OVERDUE_SHOWN`; each milestone's tasks done of all but the
 * cancelled ones, only the project's own milestones, and the closed ones
 * closed most recently; the workload of the people who still work on the
 * project, a task counting for each of its assignees and as assigned to
 * nobody once its assignees left, sorted and paged; every number the total
 * of the list it links to; the same numbers for a company's Watcher, without
 * a user ID or an address; an archived project; and a project the reader
 * can't see, or any while projects are off.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { membership, taskParticipant, user } from '@/db/schema';
import { TASK_STATUSES } from '@/lib/tasks';

import {
  inSequence,
  memberActor,
  saveSettings,
  storeMilestone,
  storeProject,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import { listTasks, type ListTasksOptions } from './list';
import {
  CLOSED_MILESTONES_SHOWN,
  OVERDUE_SHOWN,
  type ProjectOverview,
  type ProjectOverviewOptions,
  readProjectOverview,
} from './overview';
import personKey from './person-key';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
  await inSequence(
    [
      [world.staff, 'Ann Support'],
      [world.worker, 'Zoe Client'],
    ] as const,
    ([person, name]) => db.update(user).set({ name }).where(eq(user.id, person.id)),
  );
  // One "today" for the test and the service, also when a run crosses midnight.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T12:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Reads the project's overview.
 *
 * @param reader - Who reads it.
 * @param options - What differs from reading it in UTC with the workload's default state.
 * @returns The overview.
 */
const overviewFor = (reader: Actor, options: Partial<ProjectOverviewOptions> = {}) =>
  readProjectOverview(ctx, reader, world.key, { timeZone: 'UTC', ...options });

/**
 * A task's reference in the project.
 *
 * @param number - Its number.
 * @returns The reference, e.g. `T1A2B3C-4`.
 */
const ref = (number: number) => `${world.key}-${number}`;

/**
 * The person's key in the project.
 *
 * @param person - Them.
 * @param person.id - Their user ID.
 * @returns The key.
 */
const keyOf = (person: { id: string }) => personKey(world.project.id, person.id);

describe('readProjectOverview', () => {
  it('counts the tasks in each status, a subtask as a task of its own, and no other project’s', async () => {
    const parent = await storeTask(db, world.project.id);
    await storeTask(db, world.project.id, { parentId: parent.id });
    await storeTask(db, world.project.id, { status: 'in_progress' });
    await storeTask(db, world.project.id, { status: 'in_review' });
    await storeTask(db, world.project.id, { status: 'done' });
    await storeTask(db, world.project.id, { status: 'cancelled' });
    await storeTask(db, world.project.id, { status: 'cancelled' });
    await storeTask(db, (await storeProject(db)).id, { status: 'done' });

    const overview = await overviewFor(world.worker);
    expect(overview.statuses).toEqual({
      todo: 2,
      in_progress: 1,
      in_review: 1,
      done: 1,
      cancelled: 2,
    });
    expect(overview.total).toBe(7);
  });

  it('has nothing overdue and no workload for a project without open tasks', async () => {
    expect(await overviewFor(world.worker)).toEqual({
      statuses: { todo: 0, in_progress: 0, in_review: 0, done: 0, cancelled: 0 },
      total: 0,
      overdue: null,
      milestones: { open: [], closed: [], closedTotal: 0 },
      workload: null,
    });
    const closed = await storeTask(db, world.project.id, { status: 'done', dueOn: '2026-12-01' });
    await storeTaskParticipant(db, closed.id, world.worker.id, 'assignee');
    const overview = await overviewFor(world.worker);
    expect(overview.total).toBe(1);
    expect(overview.overdue).toBeNull();
    expect(overview.workload).toBeNull();
  });

  it('finds the open tasks overdue in the reader’s time zone, closed ones never', async () => {
    // 02:00 in UTC on the 16th is still the 15th in Los Angeles.
    vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
    const yesterdayInUtc = await storeTask(db, world.project.id, { dueOn: '2026-12-15' });
    await storeTask(db, world.project.id, { status: 'in_progress', dueOn: '2026-12-14' });
    await storeTask(db, world.project.id, { status: 'done', dueOn: '2026-12-01' });
    await storeTask(db, world.project.id, { status: 'cancelled', dueOn: '2026-12-01' });
    const today = await storeTask(db, world.project.id, { dueOn: '2026-12-16' });
    const subtask = await storeTask(db, world.project.id, {
      parentId: today.id,
      status: 'in_review',
      dueOn: '2026-12-10',
    });
    await inSequence([yesterdayInUtc, subtask], ({ id }) =>
      storeTaskParticipant(db, id, world.worker.id, 'assignee'),
    );

    /**
     * What the overview says is overdue in a time zone.
     *
     * @param timeZone - The reader's zone.
     * @returns How many are overdue, the ones shown, and how many of the worker's are.
     */
    const overdueIn = async (timeZone: string) => {
      const overview = await overviewFor(world.worker, { timeZone });
      return {
        total: overview.overdue?.total,
        shown: overview.overdue?.tasks.map(({ reference }) => reference),
        worker: overview.workload?.people.items.find(({ you }) => you)?.overdue,
      };
    };
    expect(await overdueIn('UTC')).toEqual({
      total: 3,
      shown: [ref(6), ref(2), ref(1)],
      worker: 2,
    });
    expect(await overdueIn('America/Los_Angeles')).toEqual({
      total: 2,
      shown: [ref(6), ref(2)],
      worker: 1,
    });
  });

  it(`shows the ${OVERDUE_SHOWN} overdue longest, the earliest due first and then by number, as a task’s page lists them`, async () => {
    const dues = [
      '2026-12-10',
      '2026-12-05',
      '2026-12-10',
      '2026-12-01',
      '2026-12-12',
      '2026-12-05',
      '2026-12-14',
    ];
    const stored = await inSequence(dues, (dueOn) =>
      storeTask(db, world.project.id, { dueOn, priority: 'high', title: `Due ${dueOn}` }),
    );
    // The one due first: number 4.
    await storeTaskParticipant(db, stored[3]?.id ?? '', world.staff.id, 'assignee');

    const overview = await overviewFor(world.manager);
    expect(overview.overdue?.total).toBe(7);
    expect(overview.overdue?.tasks.map(({ reference }) => reference)).toEqual([
      ref(4),
      ref(2),
      ref(6),
      ref(1),
      ref(3),
    ]);
    expect(overview.overdue?.tasks[0]).toEqual({
      reference: ref(4),
      title: 'Due 2026-12-01',
      status: 'todo',
      priority: 'high',
      dueOn: '2026-12-01',
      assignees: [
        {
          userId: world.staff.id,
          name: 'Ann Support',
          staff: true,
          isViewer: false,
          picture: null,
        },
      ],
    });
  });

  it('counts each milestone’s tasks done of all but the cancelled ones, only the project’s own', async () => {
    const beta = await storeMilestone(db, world.project.id, { name: 'Beta', dueOn: '2027-02-01' });
    const alpha = await storeMilestone(db, world.project.id, {
      name: 'Alpha',
      description: 'The first look.',
      dueOn: '2027-01-01',
    });
    const parent = await storeTask(db, world.project.id, { milestoneId: alpha.id, status: 'done' });
    await storeTask(db, world.project.id, {
      milestoneId: alpha.id,
      parentId: parent.id,
      status: 'done',
    });
    await storeTask(db, world.project.id, { milestoneId: alpha.id });
    await storeTask(db, world.project.id, { milestoneId: alpha.id, status: 'cancelled' });
    const other = await storeProject(db);
    const theirs = await storeMilestone(db, other.id, { name: 'Another project’s' });
    await storeTask(db, other.id, { milestoneId: theirs.id, status: 'done' });
    // A row that names another project's milestone counts for nothing here.
    await storeTask(db, world.project.id, { milestoneId: theirs.id, status: 'done' });

    const { milestones } = await overviewFor(world.watcher);
    expect(milestones).toEqual({
      open: [
        {
          id: alpha.id,
          name: 'Alpha',
          description: 'The first look.',
          dueOn: '2027-01-01',
          closedAt: null,
          done: 2,
          total: 3,
          cancelled: 1,
        },
        {
          id: beta.id,
          name: 'Beta',
          description: '',
          dueOn: '2027-02-01',
          closedAt: null,
          done: 0,
          total: 0,
          cancelled: 0,
        },
      ],
      closed: [],
      closedTotal: 0,
    });
  });

  it(`shows the ${CLOSED_MILESTONES_SHOWN} milestones closed most recently, with how many are closed`, async () => {
    const days = Array.from({ length: 12 }, (_, index) => index + 1);
    const closed = await inSequence(days, (day) =>
      storeMilestone(db, world.project.id, {
        name: `Closed ${day}`,
        closedAt: new Date(`2026-12-${String(day).padStart(2, '0')}T10:00:00Z`),
      }),
    );
    await storeTask(db, world.project.id, { milestoneId: closed[11]?.id, status: 'done' });

    const { milestones } = await overviewFor(world.worker);
    expect(milestones.open).toEqual([]);
    expect(milestones.closedTotal).toBe(12);
    expect(milestones.closed.map(({ name }) => name)).toEqual(
      days
        .toReversed()
        .slice(0, CLOSED_MILESTONES_SHOWN)
        .map((day) => `Closed ${day}`),
    );
    expect(milestones.closed[0]).toMatchObject({ name: 'Closed 12', done: 1, total: 1 });
  });

  describe('the workload', () => {
    /** Someone at the company with Work access who stopped working on the project. */
    let leaver: Actor;

    beforeEach(async () => {
      leaver = await memberActor(db, world.workCompanyId, 'client');
      const tasks = await inSequence(
        [
          {},
          { status: 'in_progress' },
          { status: 'in_review', dueOn: '2026-12-10' },
          {},
          { dueOn: '2026-12-01' },
          { status: 'done' },
          { status: 'in_progress' },
        ] as const,
        (values) => storeTask(db, world.project.id, values),
      );
      const subtask = await storeTask(db, world.project.id, { parentId: tasks[0]?.id });
      const assigned: [number, Actor][] = [
        [0, world.staff],
        [0, world.worker],
        [1, world.worker],
        [2, world.staff],
        [3, leaver],
        [5, world.worker],
        [6, world.worker],
        [6, leaver],
        // A Watcher doesn't work on the project, so their row doesn't count.
        [6, world.watcher],
      ];
      await inSequence(assigned, ([index, person]) =>
        storeTaskParticipant(db, tasks[index]?.id ?? '', person.id, 'assignee'),
      );
      await storeTaskParticipant(db, subtask.id, world.worker.id, 'assignee');
      // A subscriber isn't an assignee.
      await storeTaskParticipant(db, tasks[4]?.id ?? '', world.follower.id, 'subscriber');
      // Now a Watcher: no longer works on the project, whatever their rows say.
      await db.update(membership).set({ role: 'watcher' }).where(eq(membership.userId, leaver.id));
    });

    it('counts each person’s open tasks, a task for each of its assignees, and those assigned to nobody', async () => {
      const { workload } = await overviewFor(world.worker);
      expect(workload).toEqual({
        people: {
          items: [
            {
              key: keyOf(world.worker),
              name: 'Zoe Client',
              you: true,
              todo: 2,
              inProgress: 2,
              inReview: 0,
              overdue: 0,
              open: 4,
            },
            {
              key: keyOf(world.staff),
              name: 'Ann Support',
              you: false,
              todo: 1,
              inProgress: 0,
              inReview: 1,
              overdue: 1,
              open: 2,
            },
          ],
          total: 2,
          page: 1,
          size: 25,
        },
        // The leaver's only task, and the task nobody's on.
        unassigned: { todo: 2, inProgress: 0, inReview: 0, overdue: 1, open: 2 },
      });
    });

    it('gives each number as the total of the list it links to, in any time zone', async () => {
      // Due the day before in UTC, which in Los Angeles is still today.
      vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
      const edge = await storeTask(db, world.project.id, { dueOn: '2026-12-15' });
      await storeTaskParticipant(db, edge.id, world.worker.id, 'assignee');

      const overdueTotals = await inSequence(['UTC', 'America/Los_Angeles'], async (timeZone) => {
        const { statuses, overdue, workload } = await overviewFor(world.worker, { timeZone });
        /**
         * How many tasks the Tasks table lists for the worker with a link's filters.
         *
         * @param filters - The filters.
         * @returns The total.
         */
        const listed = async (filters: Pick<ListTasksOptions, 'status' | 'due' | 'assignee'>) =>
          (await listTasks(ctx, world.worker, world.key, { timeZone, ...filters })).total;

        await inSequence(TASK_STATUSES, async (status) => {
          expect(await listed({ status })).toBe(statuses[status]);
        });
        expect(await listed({ due: 'overdue' })).toBe(overdue?.total);
        const rows = [
          ...(workload?.people.items ?? []).map((row) => ({
            assignee: row.you ? 'me' : row.key,
            counts: row,
          })),
          { assignee: 'none', counts: workload?.unassigned },
        ];
        expect(rows).toHaveLength(3);
        await inSequence(rows, async ({ assignee, counts }) => {
          expect(counts).toMatchObject({
            todo: await listed({ assignee, status: 'todo' }),
            inProgress: await listed({ assignee, status: 'in_progress' }),
            inReview: await listed({ assignee, status: 'in_review' }),
            overdue: await listed({ assignee, due: 'overdue' }),
            open: await listed({ assignee }),
          });
        });
        return overdue?.total;
      });
      expect(overdueTotals).toEqual([3, 2]);
    });

    it('names someone without a name to show as nobody, as a task’s page does', async () => {
      await db.update(user).set({ name: '   ' }).where(eq(user.id, world.staff.id));
      const { workload } = await overviewFor(world.worker);
      expect(workload?.people.items.map(({ key, name }) => ({ key, name }))).toEqual([
        { key: keyOf(world.worker), name: 'Zoe Client' },
        { key: keyOf(world.staff), name: null },
      ]);
    });

    it('gives a company’s Watcher the same numbers as the staff, without a user ID or an address', async () => {
      const forStaff = await overviewFor(world.manager);
      const forWatcher = await overviewFor(world.watcher);
      /**
       * An overview with every user ID taken out.
       *
       * @param overview - The overview.
       * @returns It, without them.
       */
      const withoutIds = (overview: ProjectOverview): ProjectOverview => ({
        ...overview,
        overdue: overview.overdue && {
          ...overview.overdue,
          tasks: overview.overdue.tasks.map((line) => ({
            ...line,
            assignees: line.assignees.map((person) => ({ ...person, userId: null })),
          })),
        },
      });
      // The task due first is assigned to nobody; the next one to the staff member.
      expect(forStaff.overdue?.tasks[1]?.assignees[0]?.userId).toBe(world.staff.id);
      expect(forWatcher).toEqual(withoutIds(forStaff));
      const everyone = await db.select({ id: user.id, email: user.email }).from(user);
      const shown = JSON.stringify(forWatcher);
      expect(
        everyone.filter(({ id, email }) => shown.includes(id) || shown.includes(email)),
      ).toEqual([]);
    });

    it('sorts by open tasks or overdue ones, then by name, or by name alone, and pages', async () => {
      // 25 more people at the company with Work access, each with a task to do.
      const inserted = await db
        .insert(user)
        .values(
          Array.from({ length: 25 }, (_, index) => ({
            email: `worker-${index}-${world.key.toLowerCase()}@adiutor.test`,
            name: `Person ${String(index + 1).padStart(2, '0')}`,
            emailVerified: true,
          })),
        )
        .returning({ id: user.id, name: user.name });
      const people = inserted.toSorted((a, b) => a.name.localeCompare(b.name));
      await db.insert(membership).values(
        people.map(({ id }) => ({
          companyId: world.workCompanyId,
          userId: id,
          role: 'client' as const,
        })),
      );
      const tasks = await inSequence(people, () => storeTask(db, world.project.id));
      await db.insert(taskParticipant).values(
        people.map(({ id }, index) => ({
          taskId: tasks[index]?.id ?? '',
          userId: id,
          role: 'assignee' as const,
        })),
      );
      /**
       * The keys of a page of the workload.
       *
       * @param options - The table's state.
       * @returns The page's keys, and how many people there are.
       */
      const keysOf = async (options: ProjectOverviewOptions['workload']) => {
        const { workload } = await overviewFor(world.worker, { workload: options });
        return {
          keys: workload?.people.items.map(({ key }) => key),
          total: workload?.people.total,
          page: workload?.people.page,
        };
      };
      expect(await keysOf({})).toEqual({
        keys: [
          keyOf(world.worker),
          keyOf(world.staff),
          // Everyone else has one open task: by name, also with the most first.
          ...people.slice(0, 23).map((person) => keyOf(person)),
        ],
        total: 27,
        page: 1,
      });
      expect(await keysOf({ sort: 'open', dir: 'asc', page: 2 })).toEqual({
        keys: [keyOf(world.staff), keyOf(world.worker)],
        total: 27,
        page: 2,
      });
      expect((await keysOf({ sort: 'overdue' })).keys?.[0]).toBe(keyOf(world.staff));
      expect((await keysOf({ sort: 'name' })).keys?.slice(0, 3)).toEqual([
        keyOf(world.staff),
        ...people.slice(0, 2).map((person) => keyOf(person)),
      ]);
      expect(await keysOf({ sort: 'name', page: 2 })).toEqual({
        keys: [people[24]?.id, world.worker.id].map((id) => keyOf({ id: id ?? '' })),
        total: 27,
        page: 2,
      });
      // A page past the end is the last one.
      expect(await keysOf({ sort: 'name', page: 9 })).toEqual(
        await keysOf({ sort: 'name', page: 2 }),
      );
      expect((await keysOf({ sort: 'name', dir: 'desc' })).keys?.[0]).toBe(keyOf(world.worker));
    });
  });

  it('reads an archived project the same way', async () => {
    world = await storeTaskProject({ archived: true });
    const open = await storeTask(db, world.project.id, { dueOn: '2026-12-01' });
    await storeTaskParticipant(db, open.id, world.worker.id, 'assignee');
    await storeTask(db, world.project.id, { status: 'done' });
    const overview = await overviewFor(world.watcher);
    expect(overview.statuses).toMatchObject({ todo: 1, done: 1 });
    expect(overview.overdue?.total).toBe(1);
    expect(overview.workload?.people.items.map(({ key, open: count }) => [key, count])).toEqual([
      [keyOf(world.worker), 1],
    ]);
  });

  it('finds no project the reader can’t see, and none while projects are off', async () => {
    /**
     * The code the reader's overview is refused with.
     *
     * @param reader - Who asks.
     * @returns The error's code.
     */
    const refusal = (reader: Actor) =>
      overviewFor(reader).catch((error: unknown) =>
        error instanceof ServiceError ? error.code : error,
      );
    expect(await refusal(world.outsider)).toBe('not_found');
    expect(await refusal(world.otherStaff)).toBe('not_found');
    await saveSettings(db, { 'projects.enabled': false });
    expect(await refusal(world.staff)).toBe('not_found');
  });
});
