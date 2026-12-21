/**
 * @file Tests for the reminders of tasks' due dates (decision 0091,
 * `checkTaskReminders`): who is reminded of what, in their own time zone,
 * once per due date, and what the email says when it's sent.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { project, projectCompany, queuedJob, task, taskReminder, user } from '@/db/schema';

import {
  atTheSameMoment,
  saveSettings,
  sendQueuedEmails,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { checkTaskReminders } from './reminders';
import { ctx, db, sent, storeTaskProject, type TaskProject } from './test-helpers';

/** The moment of the job's run: 11:00 in Amsterdam, 23:00 in Auckland, 03:00 in Los Angeles. */
const NOW = new Date('2026-03-10T10:00:00Z');

/** A deadline the runs never reach. */
const LATER = new Date(Date.now() + 60 * 60 * 1000);

let world: TaskProject;

beforeEach(async () => {
  world = await storeTaskProject();
});

/**
 * Keeps someone in a time zone.
 *
 * @param actor - The person.
 * @param timeZone - Their zone.
 */
async function liveIn(actor: Actor, timeZone: string): Promise<void> {
  await db.update(user).set({ timeZone }).where(eq(user.id, actor.id));
}

/**
 * The reminders noted, as `<user ID>:<kind>:<due date>`, sorted.
 *
 * @returns The reminders.
 */
async function noted(): Promise<string[]> {
  const rows = await db.select().from(taskReminder);
  return rows.map(({ userId, kind, dueOn }) => `${userId}:${kind}:${dueOn}`).sort();
}

/**
 * The news about tasks queued, as `<user ID>:<event>:<due date>`, sorted.
 *
 * @returns The news.
 */
async function queued(): Promise<string[]> {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(and(eq(queuedJob.kind, 'task-update'), eq(queuedJob.status, 'queued')));
  return rows
    .map(({ payload }) => {
      const { userId, event, dueOn } = payload as { userId: string; event: string; dueOn: string };
      return `${userId}:${event}:${dueOn}`;
    })
    .sort();
}

describe('the reminders of due dates', () => {
  it('reminds the people on a task the day before, from 8:00 in their own time zone', async () => {
    const { id } = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    await storeTaskParticipant(db, id, world.follower.id, 'subscriber');
    await storeTaskParticipant(db, id, world.watcher.id, 'subscriber');
    await liveIn(world.worker, 'Europe/Amsterdam');
    await liveIn(world.follower, 'Pacific/Auckland');
    await liveIn(world.watcher, 'America/Los_Angeles');

    expect(await checkTaskReminders(ctx, LATER, NOW)).toEqual({ tasks: 1, notices: 2 });

    // It's 03:00 in Los Angeles: the watcher is reminded later.
    const expected = [
      `${world.worker.id}:due_soon:2026-03-11`,
      `${world.follower.id}:due_soon:2026-03-11`,
    ].sort();
    expect(await noted()).toEqual(expected);
    expect(await queued()).toEqual(
      [`${world.worker.id}:dueSoon:2026-03-11`, `${world.follower.id}:dueSoon:2026-03-11`].sort(),
    );

    // Run again: nobody is reminded twice.
    expect(await checkTaskReminders(ctx, LATER, NOW)).toEqual({ tasks: 1, notices: 0 });
    expect(await noted()).toEqual(expected);
  });

  it('passes over a task that’s deleted while it looks, and reminds of the next', async () => {
    const doomed = await storeTask(db, world.project.id, { dueOn: '2026-03-08' });
    const next = await storeTask(db, world.project.id, { dueOn: '2026-03-09' });
    await storeTaskParticipant(db, doomed.id, world.worker.id, 'assignee');
    await storeTaskParticipant(db, next.id, world.worker.id, 'assignee');
    await liveIn(world.worker, 'Europe/Amsterdam');
    const { second } = await atTheSameMoment(
      db,
      (tx) => tx.delete(task).where(eq(task.id, doomed.id)),
      () => checkTaskReminders(ctx, LATER, NOW),
    );
    expect(second).toEqual({ status: 'fulfilled', value: { tasks: 2, notices: 1 } });
    expect(await noted()).toEqual([`${world.worker.id}:overdue:2026-03-09`]);
  });

  it('reminds once a due date has passed, and again once it moved', async () => {
    const { id } = await storeTask(db, world.project.id, { dueOn: '2026-03-09' });
    await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    await liveIn(world.worker, 'Europe/Amsterdam');

    await checkTaskReminders(ctx, LATER, NOW);
    await checkTaskReminders(ctx, LATER, NOW);
    expect(await noted()).toEqual([`${world.worker.id}:overdue:2026-03-09`]);

    await db.update(task).set({ dueOn: '2026-03-08' }).where(eq(task.id, id));
    await checkTaskReminders(ctx, LATER, NOW);
    expect(await noted()).toEqual([
      `${world.worker.id}:overdue:2026-03-08`,
      `${world.worker.id}:overdue:2026-03-09`,
    ]);
  });

  it('reminds nobody of a closed task, a due date long ago, or while projects are off', async () => {
    const done = await storeTask(db, world.project.id, { dueOn: '2026-03-11', status: 'done' });
    const old = await storeTask(db, world.project.id, { dueOn: '2026-02-01' });
    const soon = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    for (const { id } of [done, old, soon]) {
      // eslint-disable-next-line no-await-in-loop -- one at a time on one connection
      await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    }
    await liveIn(world.worker, 'Europe/Amsterdam');

    await saveSettings(db, { 'projects.enabled': false });
    expect(await checkTaskReminders(ctx, LATER, NOW)).toEqual({ tasks: 0, notices: 0 });

    await saveSettings(db, { 'projects.enabled': true });
    expect(await checkTaskReminders(ctx, LATER, NOW)).toEqual({ tasks: 1, notices: 1 });
    expect(await noted()).toEqual([`${world.worker.id}:due_soon:2026-03-11`]);
  });

  it('reminds nobody who no longer reads the project, nor about an archived one', async () => {
    const { id } = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    await storeTaskParticipant(db, id, world.follower.id, 'subscriber');
    await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    await liveIn(world.follower, 'Europe/Amsterdam');
    await liveIn(world.worker, 'Europe/Amsterdam');

    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    await checkTaskReminders(ctx, LATER, NOW);
    expect(await noted()).toEqual([]);

    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await db
      .delete(projectCompany)
      .where(
        and(
          eq(projectCompany.projectId, world.project.id),
          eq(projectCompany.companyId, world.followCompanyId),
        ),
      );
    await checkTaskReminders(ctx, LATER, NOW);
    expect(await noted()).toEqual([`${world.worker.id}:due_soon:2026-03-11`]);
  });

  it('notes a reminder while someone’s emails about tasks are off, and sends it to nobody', async () => {
    const { id } = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    await liveIn(world.worker, 'Europe/Amsterdam');
    await db.update(user).set({ taskEmails: false }).where(eq(user.id, world.worker.id));

    await checkTaskReminders(ctx, LATER, NOW);
    await sendQueuedEmails(ctx);

    expect(await noted()).toEqual([`${world.worker.id}:due_soon:2026-03-11`]);
    expect(sent).toEqual([]);
  });

  it('reads the window page by page, so every task due in it is reached', async () => {
    for (const dueOn of ['2026-03-11', '2026-03-09', '2026-03-11']) {
      // eslint-disable-next-line no-await-in-loop -- one at a time on one connection
      const { id } = await storeTask(db, world.project.id, { dueOn });
      // eslint-disable-next-line no-await-in-loop -- one at a time on one connection
      await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    }
    await liveIn(world.worker, 'Europe/Amsterdam');

    expect(await checkTaskReminders(ctx, LATER, NOW, 1)).toEqual({ tasks: 3, notices: 3 });
    expect(await checkTaskReminders(ctx, LATER, NOW, 1)).toEqual({ tasks: 3, notices: 0 });
  });

  it('stops starting new tasks at the deadline', async () => {
    const { id } = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    await liveIn(world.worker, 'Europe/Amsterdam');

    expect(await checkTaskReminders(ctx, new Date(Date.now() - 1), NOW)).toEqual({
      tasks: 0,
      notices: 0,
    });
  });
});

describe('the email of a reminder', () => {
  it('says the task is due tomorrow, and that it’s overdue once the date passed', async () => {
    const soon = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    const late = await storeTask(db, world.project.id, {
      title: 'Write the copy',
      dueOn: '2026-03-09',
    });
    await storeTaskParticipant(db, soon.id, world.worker.id, 'assignee');
    await storeTaskParticipant(db, late.id, world.worker.id, 'assignee');
    await liveIn(world.worker, 'Europe/Amsterdam');

    await checkTaskReminders(ctx, LATER, NOW);
    await sendQueuedEmails(ctx);

    const texts = sent.map(({ text }) => text).join('\n');
    expect(sent).toHaveLength(2);
    expect(texts).toContain(`${world.key}-1 is due tomorrow`);
    expect(texts).toContain(`${world.key}-2 was due`);
    expect(texts).toContain('and is still open');
  });

  it('tells nothing of a reminder whose due date moved since', async () => {
    const { id } = await storeTask(db, world.project.id, { dueOn: '2026-03-11' });
    await storeTaskParticipant(db, id, world.worker.id, 'assignee');
    await liveIn(world.worker, 'Europe/Amsterdam');

    await checkTaskReminders(ctx, LATER, NOW);
    await db.update(task).set({ dueOn: '2026-03-20' }).where(eq(task.id, id));
    await sendQueuedEmails(ctx);

    expect(sent).toEqual([]);
  });
});
