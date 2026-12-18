/**
 * @file Tests for the emails about tasks (decision 0091): who is told of
 * which change (`tellPeopleOnTask` and the others, never whoever made it),
 * and what the email shows when it's sent (`readTaskUpdate` through the
 * `task-update` job): one email per person and task, nothing for someone
 * who turned them off, is no longer on the task or no longer reads its
 * project, and news that's no longer true left out.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  project,
  projectCompany,
  queuedJob,
  requestSignInLink,
  taskParticipant,
  user,
} from '@/db/schema';
import { writtenMentionMarker } from '@/lib/requests';

import {
  saveSettings,
  sendQueuedEmails,
  storeTask,
  storeTaskParticipant,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { changeTaskAssignees } from './assignees';
import { commentOnTask } from './comments';
import { createTask } from './create';
import { editTaskComment } from './edits';
import personKey from './person-key';
import { changeTaskStatus } from './status';
import { changeTaskSubscribers, subscribeToTask } from './subscribers';
import { ctx, db, sent, storeTaskProject, type TaskProject } from './test-helpers';

let world: TaskProject;
let ref: string;
let taskId: string;

beforeEach(async () => {
  world = await storeTaskProject();
  taskId = (await storeTask(db, world.project.id, { title: 'Replace the hero image' })).id;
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
 * A mention of someone in a text that's being written, as the editor writes it.
 *
 * @param actor - The person.
 * @returns The marker.
 */
function mentionOf(actor: Actor): string {
  return writtenMentionMarker(actor.name, keyOf(actor));
}

/**
 * The news queued about tasks, as `<user ID>:<event>`, sorted.
 *
 * @returns The news.
 */
async function queuedNews(): Promise<string[]> {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(and(eq(queuedJob.kind, 'task-update'), eq(queuedJob.status, 'queued')));
  return rows
    .map(({ payload }) => {
      const { userId, event } = payload as { userId: string; event: string };
      return `${userId}:${event}`;
    })
    .sort();
}

/**
 * The news someone gets, as `<user ID>:<event>`.
 *
 * @param actor - The person.
 * @param event - What they're told.
 * @returns The news.
 */
function news(actor: Actor, event: string): string {
  return `${actor.id}:${event}`;
}

/**
 * The email sent to someone, if any.
 *
 * @param actor - The person.
 * @returns The email.
 */
function emailTo(actor: Actor) {
  return sent.find(({ to }) => to === actor.email);
}

describe('who is told about a task', () => {
  it('tells everyone on it of a comment but whoever wrote it, and someone it mentions of the mention', async () => {
    await storeTaskParticipant(db, taskId, world.staff.id, 'assignee');
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    await storeTaskParticipant(db, taskId, world.worker.id, 'subscriber');

    await commentOnTask(ctx, world.worker, {
      task: ref,
      text: `Done, ${mentionOf(world.follower)} can you check?`,
    });

    expect(await queuedNews()).toEqual(
      [news(world.staff, 'comment'), news(world.follower, 'mentioned')].sort(),
    );
  });

  it('tells someone a comment mentions who wasn’t on the task yet, as it subscribes them', async () => {
    await commentOnTask(ctx, world.staff, { task: ref, text: `Hi ${mentionOf(world.watcher)}` });

    expect(await queuedNews()).toEqual([news(world.watcher, 'mentioned')]);
  });

  it('tells everyone on it of a new status, never title, priority or due date changes', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    await storeTaskParticipant(db, taskId, world.staff.id, 'subscriber');

    await changeTaskStatus(ctx, world.staff, { task: ref, from: 'todo', to: 'in_progress' });

    expect(await queuedNews()).toEqual([news(world.follower, 'status')]);
  });

  it('tells the people someone else assigns, never whoever assigns themself or the people removed', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');

    await changeTaskAssignees(ctx, world.staff, {
      task: ref,
      add: [keyOf(world.staff), keyOf(world.worker)],
      remove: [],
    });
    expect(await queuedNews()).toEqual([news(world.worker, 'assigned')]);

    await db.delete(queuedJob);
    await changeTaskAssignees(ctx, world.staff, {
      task: ref,
      add: [],
      remove: [keyOf(world.worker)],
    });
    expect(await queuedNews()).toEqual([]);
  });

  it('tells the people someone else subscribes, never whoever subscribes themself', async () => {
    await subscribeToTask(ctx, world.follower, { task: ref });
    await changeTaskSubscribers(ctx, world.staff, {
      task: ref,
      add: [keyOf(world.watcher), keyOf(world.staff)],
      remove: [],
    });

    expect(await queuedNews()).toEqual([news(world.watcher, 'subscribed')]);
  });

  it('tells the people a new task’s description mentions, and those an edit mentions newly', async () => {
    const { reference } = await createTask(ctx, world.staff, {
      project: world.key,
      title: 'Write the copy',
      description: `For ${mentionOf(world.follower)}`,
      priority: 'normal',
      due: '',
    });
    expect(await queuedNews()).toEqual([news(world.follower, 'mentioned')]);

    await db.delete(queuedJob);
    const { id } = await commentOnTask(ctx, world.worker, {
      task: reference,
      text: `Ask ${mentionOf(world.follower)}`,
    });
    await db.delete(queuedJob);
    await editTaskComment(ctx, world.worker, {
      task: reference,
      comment: id,
      text: `Ask ${mentionOf(world.follower)} and ${mentionOf(world.watcher)}`,
      edits: 0,
    });

    // The follower was mentioned already; the watcher is new.
    expect(await queuedNews()).toEqual([news(world.watcher, 'mentioned')]);
  });
});

describe('the emails about a task', () => {
  it('sends one email per person for what a tick finds, naming people and the task', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    await storeTaskParticipant(db, taskId, world.worker.id, 'assignee');

    await commentOnTask(ctx, world.staff, { task: ref, text: 'The **new** image is up.' });
    await changeTaskStatus(ctx, world.staff, { task: ref, from: 'todo', to: 'in_review' });
    await sendQueuedEmails(ctx);

    expect(sent.map(({ to }) => to).sort()).toEqual(
      [world.follower.email, world.worker.email].sort(),
    );
    const email = emailTo(world.follower);
    expect(email?.subject).toBe(`${ref}: Replace the hero image`);
    expect(email?.text).toContain(`${world.staff.name} commented:`);
    expect(email?.html).toContain('<strong>new</strong>');
    expect(email?.text).toContain('from To do to In review');
    // Its link is the follower's own, which signs them in and opens the task at the comment.
    expect(email?.text).toMatch(
      /\/api\/auth\/request-link\/sign-in\?token=[\w-]+&entry=[\da-f-]+#comment-[\da-f-]+/,
    );
    const links = await db
      .select({ userId: requestSignInLink.userId, taskId: requestSignInLink.taskId })
      .from(requestSignInLink);
    expect(links).toEqual(expect.arrayContaining([{ userId: world.follower.id, taskId }]));
    expect(email?.text).not.toContain(world.staff.email);
    expect(emailTo(world.worker)?.text).toContain('assigned to you');
  });

  it('sends nothing to someone who turned emails about tasks off, even what was on its way', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    await commentOnTask(ctx, world.staff, { task: ref, text: 'Looks good.' });

    await db.update(user).set({ taskEmails: false }).where(eq(user.id, world.follower.id));
    await sendQueuedEmails(ctx);

    expect(sent).toEqual([]);
  });

  it('sends nothing to someone no longer on the task, or no longer in its project', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    await storeTaskParticipant(db, taskId, world.worker.id, 'subscriber');
    await commentOnTask(ctx, world.staff, { task: ref, text: 'Looks good.' });

    await db
      .delete(taskParticipant)
      .where(and(eq(taskParticipant.taskId, taskId), eq(taskParticipant.userId, world.worker.id)));
    await db
      .delete(projectCompany)
      .where(
        and(
          eq(projectCompany.projectId, world.project.id),
          eq(projectCompany.companyId, world.followCompanyId),
        ),
      );
    await sendQueuedEmails(ctx);

    expect(sent).toEqual([]);
  });

  it('sends nothing about a task of an archived project, or while projects are off', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    await commentOnTask(ctx, world.staff, { task: ref, text: 'Looks good.' });
    await db
      .update(project)
      .set({ archivedAt: new Date() })
      .where(eq(project.id, world.project.id));
    await sendQueuedEmails(ctx);
    expect(sent).toEqual([]);

    await db.update(project).set({ archivedAt: null }).where(eq(project.id, world.project.id));
    await commentOnTask(ctx, world.staff, { task: ref, text: 'Looks good.' });
    await saveSettings(db, { 'projects.enabled': false });
    await sendQueuedEmails(ctx);
    expect(sent).toEqual([]);
  });

  it('tells a comment whose mention an edit took out as a comment, and an assignment taken back not at all', async () => {
    await storeTaskParticipant(db, taskId, world.follower.id, 'subscriber');
    const { id } = await commentOnTask(ctx, world.worker, {
      task: ref,
      text: `Hi ${mentionOf(world.follower)}`,
    });
    await editTaskComment(ctx, world.worker, { task: ref, comment: id, text: 'Hi all', edits: 0 });
    await changeTaskAssignees(ctx, world.staff, {
      task: ref,
      add: [keyOf(world.worker)],
      remove: [],
    });
    await changeTaskAssignees(ctx, world.staff, {
      task: ref,
      add: [],
      remove: [keyOf(world.worker)],
    });
    await sendQueuedEmails(ctx);

    const text = emailTo(world.follower)?.text;
    expect(text).toContain(`${world.worker.name} commented:`);
    expect(text).not.toContain('mentioned you');
    // The worker commented themselves and was unassigned since: nothing is news for them.
    expect(emailTo(world.worker)).toBeUndefined();
  });
});
