/**
 * @file Integration tests for time on a task (decision 0093): logging one's
 * own time and, as the project's lead or a staff Admin or Manager who works
 * on it, someone else's; correcting and removing it from the version the
 * page showed, each change with a `time` entry and a version, without moving
 * the task's last activity; the limits of an entry and of a task; what every
 * reader of the task reads of it; and who may do what.
 */
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { membership, project, task, taskEntry, taskTime, taskTimeVersion, user } from '@/db/schema';
import { todayIn } from '@/lib/calendar';
import { defined } from '@/lib/defined';
import { MAX_TASK_TIME_ENTRIES } from '@/lib/input-rules';

import {
  saveSettings,
  signedInAs,
  staffMemberOf,
  storeTask,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ServiceError } from '../errors';
import recipientTimeZone from '../recipient-time-zone';
import { getTask } from './detail';
import personKey from './person-key';
import { ctx, db, storeTaskProject, type TaskProject } from './test-helpers';
import { changeTaskTime, logTaskTime, removeTaskTime } from './time';

/** When the task was last active before the tests. */
const LAST_ACTIVE = new Date('2026-12-01T09:00:00Z');

/** A day that has passed, to log time on. */
const DAY = '2026-12-10';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id, { lastActivityAt: LAST_ACTIVE })).id;
  ref = `${world.key}-1`;
});

/**
 * How a change ends.
 *
 * @param run - The change.
 * @returns What it returned as JSON, or the service error's code and message.
 */
async function outcome(run: () => Promise<unknown>): Promise<string> {
  try {
    return JSON.stringify(await run());
  } catch (error) {
    if (error instanceof ServiceError) {
      return `${error.code}: ${error.key}`;
    }
    throw error;
  }
}

/**
 * Logs time on the task.
 *
 * @param actor - Who logs it.
 * @param values - What differs from an hour and a half of the actor's own on {@link DAY}.
 * @returns The time's ID.
 */
async function log(
  actor: Actor,
  values: Partial<Parameters<typeof logTaskTime>[2]> = {},
): Promise<string> {
  return (
    await logTaskTime(ctx, actor, {
      task: ref,
      worker: '',
      day: DAY,
      hours: '1',
      minutes: '30',
      description: 'Drew the banner',
      ...values,
    })
  ).id;
}

/**
 * Reads the task's time as it's stored, oldest first.
 *
 * @returns Each entry's worker, day, minutes, what was done, version and whether it's removed.
 */
async function stored() {
  return (
    await db
      .select({
        userId: taskTime.userId,
        workedOn: taskTime.workedOn,
        minutes: taskTime.minutes,
        description: taskTime.description,
        version: taskTime.version,
        removedAt: taskTime.removedAt,
      })
      .from(taskTime)
      .where(eq(taskTime.taskId, taskId))
      .orderBy(asc(taskTime.id))
  ).map(({ removedAt, ...row }) => ({ ...row, removed: removedAt !== null }));
}

/**
 * Reads the task's history entries about time, oldest first, each with the
 * version it left.
 *
 * @returns Each entry's author, change, and the time's version and minutes after it.
 */
async function timeEntries() {
  return db
    .select({
      authorId: taskEntry.authorId,
      to: taskEntry.toValue,
      from: taskEntry.fromValue,
      version: taskTimeVersion.version,
      userId: taskTimeVersion.userId,
      minutes: taskTimeVersion.minutes,
    })
    .from(taskEntry)
    .innerJoin(taskTimeVersion, eq(taskTimeVersion.entryId, taskEntry.id))
    .where(eq(taskEntry.taskId, taskId))
    .orderBy(asc(taskEntry.id));
}

/**
 * Reads when the task was last active.
 *
 * @returns The moment.
 */
async function lastActivity(): Promise<Date | undefined> {
  const [row] = await db
    .select({ lastActivityAt: task.lastActivityAt })
    .from(task)
    .where(eq(task.id, taskId));
  return row?.lastActivityAt;
}

/** Makes the worker (a Client at the company with Work access) the project's lead. */
async function workerLeads(): Promise<void> {
  await db.update(project).set({ leadId: world.worker.id }).where(eq(project.id, world.project.id));
}

describe('logTaskTime', () => {
  it('logs the actor’s own time, with an entry and a version, and leaves the last activity', async () => {
    await log(world.worker);
    expect(await stored()).toEqual([
      {
        userId: world.worker.id,
        workedOn: DAY,
        minutes: 90,
        description: 'Drew the banner',
        version: 1,
        removed: false,
      },
    ]);
    expect(await timeEntries()).toEqual([
      {
        authorId: world.worker.id,
        to: 'logged',
        from: null,
        version: 1,
        userId: world.worker.id,
        minutes: 90,
      },
    ]);
    expect(await lastActivity()).toEqual(LAST_ACTIVE);
    // Their own key is themselves too, and staff on the project log theirs.
    await log(world.worker, { worker: personKey(world.project.id, world.worker.id), hours: '' });
    await log(world.staff, { minutes: '' });
    expect((await stored()).map(({ userId, minutes }) => [userId, minutes])).toEqual([
      [world.worker.id, 90],
      [world.worker.id, 30],
      [world.staff.id, 60],
    ]);
  });

  it('logs time for someone who works on the project as the lead or a manager on it', async () => {
    await workerLeads();
    const staffKey = personKey(world.project.id, world.staff.id);
    await log(world.worker, { worker: staffKey });
    const manager = await staffMemberOf(db, world.project.id, 'manager');
    await log(manager, { worker: personKey(world.project.id, world.worker.id) });
    expect((await stored()).map(({ userId }) => userId)).toEqual([world.staff.id, world.worker.id]);
    expect((await timeEntries()).map(({ authorId, userId }) => [authorId, userId])).toEqual([
      [world.worker.id, world.staff.id],
      [manager.id, world.worker.id],
    ]);
    // Nobody who doesn't work on the project, and no key from elsewhere.
    const actor = world.worker;
    for (const worker of [
      personKey(world.project.id, world.follower.id),
      personKey(world.project.id, world.manager.id),
      'not-a-key',
      'x'.repeat(200),
    ]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await outcome(() => log(actor, { worker }))).toBe(
        'invalid: errors.tasks.time.notWorker',
      );
    }
  });

  it('refuses to log for someone else without being the lead or a manager on the project', async () => {
    const workerKey = personKey(world.project.id, world.worker.id);
    expect(await outcome(() => log(world.staff, { worker: workerKey }))).toBe(
      'forbidden: errors.forbidden',
    );
    // A lead who stops working on the project leads no more.
    await workerLeads();
    await db
      .update(project)
      .set({ leadId: world.follower.id })
      .where(eq(project.id, world.project.id));
    expect(
      await outcome(() =>
        log(world.follower, { worker: personKey(world.project.id, world.staff.id) }),
      ),
    ).toBe('forbidden: errors.forbidden');
    expect(await stored()).toEqual([]);
  });

  it('takes a minute to a day, on a day that has passed from 2000 on, with one line of what was done', async () => {
    const actor = world.worker;
    for (const [values, error] of [
      [{ hours: '', minutes: '' }, 'invalid: errors.time.amount'],
      [{ hours: '0', minutes: '0' }, 'invalid: errors.time.amount'],
      [{ hours: '24', minutes: '1' }, 'invalid: errors.time.amount'],
      [{ hours: '25', minutes: '' }, 'invalid: errors.time.amount'],
      [{ minutes: '60' }, 'invalid: errors.time.amount'],
      [{ day: '2999-01-01' }, 'invalid: errors.time.day'],
      [{ day: '1999-12-31' }, 'invalid: errors.time.day'],
    ] as const) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await outcome(() => log(actor, values))).toBe(error);
    }
    await expect(log(world.worker, { day: '2026-02-30' })).rejects.toThrow(ZodError);
    await expect(log(world.worker, { description: '' })).rejects.toThrow(ZodError);
    await expect(log(world.worker, { description: 'Two\nlines' })).rejects.toThrow(ZodError);
    await log(world.worker, { hours: '24', minutes: '0', day: '2000-01-01' });
    expect((await stored()).map(({ minutes }) => minutes)).toEqual([24 * 60]);
  });

  it('holds at most MAX_TASK_TIME_ENTRIES entries that aren’t removed', async () => {
    await db.insert(taskTime).values(
      Array.from({ length: MAX_TASK_TIME_ENTRIES }, () => ({
        taskId,
        userId: world.worker.id,
        workedOn: DAY,
        minutes: 15,
        description: 'Checked the banner',
      })),
    );
    expect(await outcome(() => log(world.worker))).toBe('invalid: errors.tasks.time.full');
    await db.update(taskTime).set({ removedAt: new Date() }).where(eq(taskTime.taskId, taskId));
    await log(world.worker);
  });
});

describe('changeTaskTime', () => {
  it('corrects the day, the time and what was done from the version shown, keeping who worked it', async () => {
    const time = await log(world.worker);
    /**
     * Corrects the entry to the 11th, with what was done again.
     *
     * @param actor - Who corrects it.
     * @param version - The version they saw.
     * @param minutes - The minutes it took.
     * @returns What the change did.
     */
    const change = (actor: Actor, version: number, minutes = '45') =>
      changeTaskTime(ctx, actor, {
        task: ref,
        time,
        version,
        day: '2026-12-11',
        hours: '',
        minutes,
        description: 'Drew the banner again',
      });
    expect(await change(world.worker, 1)).toEqual({ changed: true });
    // The same again changes nothing, and leaves no entry.
    expect(await change(world.worker, 2)).toEqual({ changed: false });
    // From a version that isn't the time's anymore, it's refused.
    expect(await outcome(() => change(world.worker, 1, '50'))).toBe(
      'conflict: errors.tasks.time.changed',
    );
    expect(await outcome(() => change(world.worker, 0, '50'))).toBe(
      'conflict: errors.tasks.time.changed',
    );
    expect(await stored()).toEqual([
      {
        userId: world.worker.id,
        workedOn: '2026-12-11',
        minutes: 45,
        description: 'Drew the banner again',
        version: 2,
        removed: false,
      },
    ]);
    expect((await timeEntries()).map(({ to, version, minutes }) => [to, version, minutes])).toEqual(
      [
        ['logged', 1, 90],
        ['changed', 2, 45],
      ],
    );
    expect(await lastActivity()).toEqual(LAST_ACTIVE);
  });

  it('lets only the lead and the managers on the project correct someone else’s time', async () => {
    const time = await log(world.worker);
    /**
     * Corrects the worker's entry to two hours.
     *
     * @param actor - Who corrects it.
     * @returns How the change ended.
     */
    const change = (actor: Actor) =>
      outcome(() =>
        changeTaskTime(ctx, actor, {
          task: ref,
          time,
          version: 1,
          day: DAY,
          hours: '2',
          minutes: '',
          description: 'Drew the banner',
        }),
      );
    expect(await change(world.staff)).toBe('forbidden: errors.forbidden');
    const manager = await staffMemberOf(db, world.project.id, 'manager');
    expect(await change(manager)).toBe(JSON.stringify({ changed: true }));
    expect(await stored()).toEqual([
      expect.objectContaining({ userId: world.worker.id, minutes: 120, version: 2 }),
    ]);
    expect(
      await outcome(() =>
        changeTaskTime(ctx, world.staff, {
          task: ref,
          time: '00000000-0000-7000-8000-000000000000',
          version: 1,
          day: DAY,
          hours: '1',
          minutes: '',
          description: 'Nothing',
        }),
      ),
    ).toBe('not_found: errors.notFound');
    // Nor time on another task, sent with this task's reference.
    await storeTask(db, world.project.id);
    const elsewhere = `${world.key}-2`;
    for (const run of [
      () =>
        changeTaskTime(ctx, world.staff, {
          task: elsewhere,
          time,
          version: 2,
          day: DAY,
          hours: '1',
          minutes: '',
          description: 'Nothing',
        }),
      () => removeTaskTime(ctx, world.staff, { task: elsewhere, time, version: 2 }),
    ]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await outcome(run)).toBe('not_found: errors.notFound');
    }
  });
});

describe('a correction keeping the day', () => {
  it('isn’t checked against today again, while moving to a day to come is refused', async () => {
    // Logged today in a zone ahead of the corrector's: a day to come for them.
    const tomorrow = new Date(
      `${todayIn(await recipientTimeZone(ctx, world.worker.timeZone))}T12:00:00Z`,
    );
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const ahead = tomorrow.toISOString().slice(0, 10);
    const [row] = await db
      .insert(taskTime)
      .values({
        taskId,
        userId: world.worker.id,
        workedOn: ahead,
        minutes: 30,
        description: 'Ahead',
      })
      .returning({ id: taskTime.id });
    const time = defined(row, 'the entry').id;
    const other = await log(world.worker);
    /**
     * Corrects an entry to a day and an hour.
     *
     * @param id - The entry.
     * @param day - The day sent.
     * @param version - The version the page showed.
     * @returns How the change ended.
     */
    const correct = (id: string, day: string, version: number) =>
      outcome(() =>
        changeTaskTime(ctx, world.worker, {
          task: ref,
          time: id,
          version,
          day,
          hours: '1',
          minutes: '',
          description: 'Corrected',
        }),
      );
    expect(await correct(time, ahead, 1)).toBe(JSON.stringify({ changed: true }));
    expect(await correct(other, ahead, 1)).toBe('invalid: errors.time.day');
    // Moving it to a later day to come is refused too.
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    expect(await correct(time, tomorrow.toISOString().slice(0, 10), 2)).toBe(
      'invalid: errors.time.day',
    );
  });
});

describe('time of someone who left', () => {
  it('is corrected and removed by the lead or a manager on the project, not by the one who left', async () => {
    const first = await log(world.worker);
    const second = await log(world.worker);
    // Their company's access to the project is gone: they can't work on it anymore.
    await db.delete(membership).where(eq(membership.userId, world.worker.id));
    /**
     * The one who left removes an entry of theirs.
     *
     * @param time - The entry.
     * @returns How it ended.
     */
    const own = (time: string) =>
      outcome(() => removeTaskTime(ctx, world.worker, { task: ref, time, version: 1 }));
    expect(await own(first)).toMatch(/^(forbidden|not_found): /);
    const manager = await staffMemberOf(db, world.project.id, 'manager');
    await changeTaskTime(ctx, manager, {
      task: ref,
      time: first,
      version: 1,
      day: DAY,
      hours: '2',
      minutes: '',
      description: 'Drew the banner',
    });
    // Or their account is gone, so the entry has no worker.
    await db.delete(user).where(eq(user.id, world.worker.id));
    expect((await stored()).map(({ userId }) => userId)).toEqual([null, null]);
    await changeTaskTime(ctx, manager, {
      task: ref,
      time: second,
      version: 1,
      day: DAY,
      hours: '3',
      minutes: '',
      description: 'Drew the banner',
    });
    await removeTaskTime(ctx, manager, { task: ref, time: first, version: 2 });
    expect(await stored()).toEqual([
      expect.objectContaining({ minutes: 120, removed: true, version: 3 }),
      expect.objectContaining({ minutes: 180, removed: false, version: 2 }),
    ]);
  });
});

describe('who a time entry says worked it', () => {
  it('says whether the worker is who logged, corrected or removed it', async () => {
    await workerLeads();
    await log(world.worker, { description: 'Own' });
    await log(world.worker, {
      worker: personKey(world.project.id, world.staff.id),
      description: 'For staff',
    });
    const view = await getTask(ctx, world.worker, ref);
    expect(
      view.history.entries
        .filter(({ kind }) => kind === 'time')
        .map(({ time, workerIsAuthor }) => [time?.description, workerIsAuthor]),
    ).toEqual([
      ['For staff', false],
      ['Own', true],
    ]);
  });
});

describe('removeTaskTime', () => {
  it('removes time from the version shown, keeping its row and a last version', async () => {
    const time = await log(world.worker);
    expect(
      await outcome(() => removeTaskTime(ctx, world.staff, { task: ref, time, version: 1 })),
    ).toBe('forbidden: errors.forbidden');
    await removeTaskTime(ctx, world.worker, { task: ref, time, version: 1 });
    expect(
      await outcome(() => removeTaskTime(ctx, world.worker, { task: ref, time, version: 2 })),
    ).toBe('conflict: errors.tasks.time.changed');
    expect(await stored()).toEqual([expect.objectContaining({ version: 2, removed: true })]);
    expect((await timeEntries()).map(({ to, version, minutes }) => [to, version, minutes])).toEqual(
      [
        ['logged', 1, 90],
        ['removed', 2, 90],
      ],
    );
    const view = await getTask(ctx, world.worker, ref);
    expect(view.time.entries).toEqual([]);
    expect(view.time.totalMinutes).toBe(0);
    expect(await lastActivity()).toEqual(LAST_ACTIVE);
  });
});

describe('who may log time', () => {
  it('lets whoever works on the project log in any status, and refuses everyone else', async () => {
    await db.update(task).set({ status: 'done' }).where(eq(task.id, taskId));
    const time = await log(world.worker);
    /**
     * Each change to time by someone.
     *
     * @param actor - Who changes it.
     * @returns How each ended.
     */
    const tryAll = async (actor: Actor) => [
      await outcome(() => log(actor)),
      await outcome(() =>
        changeTaskTime(ctx, actor, {
          task: ref,
          time,
          version: 1,
          day: DAY,
          hours: '1',
          minutes: '',
          description: 'Drew it',
        }),
      ),
      await outcome(() => removeTaskTime(ctx, actor, { task: ref, time, version: 1 })),
    ];
    for (const actor of [world.follower, world.watcher, world.finance, world.manager]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await tryAll(actor)).toEqual(Array(3).fill('forbidden: errors.forbidden'));
    }
    for (const actor of [world.outsider, world.otherStaff]) {
      // eslint-disable-next-line no-await-in-loop -- One at a time.
      expect(await tryAll(actor)).toEqual(Array(3).fill('not_found: errors.notFound'));
    }
    (await tryAll(signedInAs(world.worker, world.manager))).forEach((result) => {
      expect(result).toMatch(/^signed_in_as/);
    });
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    expect(await tryAll(world.worker)).toEqual(Array(3).fill('invalid: errors.projects.archived'));
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await saveSettings(db, { 'projects.enabled': false });
    expect(await tryAll(world.worker)).toEqual(Array(3).fill('not_found: errors.notFound'));
    await saveSettings(db, { 'projects.enabled': true });
    expect((await stored()).length).toBe(1);
  });
});

describe('reading time on a task', () => {
  it('shows every reader the entries and their total, and each what they may do', async () => {
    const first = await log(world.worker);
    await log(world.staff, { day: '2026-12-12', hours: '2', minutes: '' });
    await changeTaskTime(ctx, world.worker, {
      task: ref,
      time: first,
      version: 1,
      day: DAY,
      hours: '',
      minutes: '45',
      description: 'Drew the banner',
    });

    const asWorker = await getTask(ctx, world.worker, ref);
    expect(asWorker.time).toEqual({
      entries: [
        expect.objectContaining({
          day: '2026-12-12',
          minutes: 120,
          version: 1,
          changed: false,
          mayChange: false,
          worker: expect.objectContaining({ userId: null, staff: true, isViewer: false }),
        }),
        expect.objectContaining({
          id: first,
          day: DAY,
          minutes: 45,
          version: 2,
          changed: true,
          mayChange: true,
          worker: expect.objectContaining({ isViewer: true }),
        }),
      ],
      totalMinutes: 165,
      mayLog: true,
      mayLogForOthers: false,
    });
    // The history says what each change set.
    expect(
      asWorker.history.entries
        .filter(({ kind }) => kind === 'time')
        .map(({ to, time }) => [to, time?.minutes, time?.description]),
    ).toEqual([
      ['changed', 45, 'Drew the banner'],
      ['logged', 120, 'Drew the banner'],
      ['logged', 90, 'Drew the banner'],
    ]);

    // Someone who only follows reads it all, without changing anything.
    const asFollower = await getTask(ctx, world.follower, ref);
    expect(asFollower.time.totalMinutes).toBe(165);
    expect(asFollower.time.mayLog).toBe(false);
    expect(asFollower.time.entries.map(({ mayChange }) => mayChange)).toEqual([false, false]);
    // The staff get the worker's ID, for the link to their page.
    const manager = await staffMemberOf(db, world.project.id, 'manager');
    const asManager = await getTask(ctx, manager, ref);
    expect(asManager.time.entries.map(({ worker }) => worker.userId)).toEqual([
      world.staff.id,
      world.worker.id,
    ]);
    expect(asManager.time.mayLogForOthers).toBe(true);
    expect(asManager.time.entries.map(({ mayChange }) => mayChange)).toEqual([true, true]);
    // Nothing changes while signed in as someone.
    const signedIn = await getTask(ctx, signedInAs(world.worker, manager), ref);
    expect(signedIn.time.mayLog).toBe(false);
    expect(signedIn.time.entries.map(({ mayChange }) => mayChange)).toEqual([false, false]);
  });
});
