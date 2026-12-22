/**
 * @file Integration tests for the job that deletes projects for good once
 * their planned deletion is due (decision 0100): nothing of one is left
 * anywhere in the database but its key, which stays taken; its files are
 * noted; other projects, companies and people stay; one that isn't due, was
 * cancelled, or while projects are off, stays; and a run that was stopped
 * halfway goes on at the next one, and one that fails doesn't hold up the
 * others.
 */
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  deletedFile,
  plannedDeletion,
  project,
  retiredProjectKey,
  task,
  taskEntry,
  taskLabel,
} from '@/db/schema';

import {
  auditEvents,
  companyPersonOf,
  createStaffSettings,
  minutesAgo,
  saveSettings,
  setupTestContext,
  staffActor,
  staffMemberOf,
  storeAttachment,
  storeLabel,
  storeMilestone,
  storeProject,
  storeTask,
  tablesWith,
  turnOnProjects,
} from '../../../../tests/integration/helpers';
import { setRequestPrefix } from '../../people/staff';
import { createProject } from '../../projects';
import plannedDeletions from './planned-deletions';

const { ctx, db, storage } = setupTestContext();

/** What the job counts of companies, when it deletes none (`company-deletion.int.test.ts`). */
const NO_COMPANIES = { deletedCompanies: 0, deletedRequests: 0, deletedAccounts: 0 };

/** What's written everywhere in the project that's deleted, to look for afterwards. */
const SECRET = 'swordfish';

beforeEach(async () => {
  await createStaffSettings(db);
  await turnOnProjects(db);
});

/**
 * Runs the job with a minute to go, or with none.
 *
 * @param seconds - How long until its deadline.
 * @returns What it counted.
 */
async function run(seconds = 60) {
  const { summary } = await plannedDeletions.run(ctx, {
    deadline: new Date(Date.now() + seconds * 1000),
  });
  return summary;
}

/**
 * An archived project whose deletion is planned.
 *
 * @param dueAt - When it's due.
 * @returns The project.
 */
async function plannedProject(dueAt: Date) {
  const stored = await storeProject(db, {
    name: `The ${SECRET} site`,
    description: `About ${SECRET}.`,
    archivedAt: minutesAgo(60),
  });
  await db.insert(plannedDeletion).values({ projectId: stored.id, dueAt });
  return stored;
}

describe('planned-deletions', () => {
  it('leaves nothing of a project but its key, which nothing can take', async () => {
    const doomed = await plannedProject(minutesAgo(1));
    const { person, companyId } = await companyPersonOf(db, doomed.id, 'work', 'admin');
    const member = await staffMemberOf(db, doomed.id, 'support');
    const milestone = await storeMilestone(db, doomed.id, { name: `${SECRET} launch` });
    const label = await storeLabel(db, doomed.id, { key: SECRET, name: SECRET });
    const parent = await storeTask(db, doomed.id, { title: SECRET, milestoneId: milestone.id });
    const child = await storeTask(db, doomed.id, { title: SECRET, parentId: parent.id });
    await db.insert(taskLabel).values({ taskId: parent.id, labelId: label.id });
    await db.insert(taskEntry).values([
      { taskId: parent.id, kind: 'comment', authorId: member.id, body: SECRET },
      { taskId: child.id, kind: 'comment', authorId: person.id, body: SECRET },
    ]);
    const file = await storeAttachment(db, storage, { taskId: child.id, name: `${SECRET}.txt` });
    const other = await storeProject(db);
    const otherTask = await storeTask(db, other.id);

    expect(await run()).toEqual({ deletedProjects: 1, deletedTasks: 2, ...NO_COMPANIES });

    expect(await tablesWith(db, SECRET)).toEqual([]);
    expect(await tablesWith(db, doomed.id)).toEqual([]);
    expect(await db.select({ id: deletedFile.attachmentId }).from(deletedFile)).toEqual([
      { id: file },
    ]);
    expect(await auditEvents(db, { action: 'project_deleted' })).toEqual([
      expect.objectContaining({ actorUserId: null, details: { projectKey: doomed.key } }),
    ]);
    expect(await db.select({ id: task.id }).from(task)).toEqual([{ id: otherTask.id }]);
    expect(await tablesWith(db, companyId)).toContain('company');
    expect(await tablesWith(db, person.id)).toContain('user');

    expect(await db.select({ key: retiredProjectKey.key }).from(retiredProjectKey)).toEqual([
      { key: doomed.key },
    ]);
    const admin = await staffActor(db, 'platform_admin');
    await expect(
      createProject(ctx, admin, { key: doomed.key, name: 'Again', description: '' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.keyTaken' });
    expect(await run()).toEqual({ deletedProjects: 0, deletedTasks: 0, ...NO_COMPANIES });
  });

  it('never lets the request prefix become a deleted project’s key', async () => {
    await db.insert(retiredProjectKey).values({ key: 'WEB' });
    const admin = await staffActor(db, 'platform_admin');
    await expect(setRequestPrefix(ctx, admin, 'WEB')).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.projects.prefixIsKey',
    });
  });

  it('leaves one that isn’t due, and every one while projects are off', async () => {
    const later = await plannedProject(new Date(Date.now() + 60_000));
    const due = await plannedProject(minutesAgo(1));
    await saveSettings(db, { 'projects.enabled': false });
    expect(await run()).toEqual({ deletedProjects: 0, deletedTasks: 0, ...NO_COMPANIES });
    await turnOnProjects(db);
    expect(await run()).toEqual({ deletedProjects: 1, deletedTasks: 0, ...NO_COMPANIES });
    const left = await db
      .select({ id: project.id, startedAt: project.deletionStartedAt })
      .from(project);
    expect(left).toEqual([{ id: later.id, startedAt: null }]);
    expect(due.id).not.toBe(later.id);
  });

  it('starts nothing past its deadline, and goes on with one that was stopped halfway', async () => {
    const waiting = await plannedProject(minutesAgo(30));
    const halfway = await plannedProject(minutesAgo(1));
    for (let count = 0; count < 27; count += 1) {
      // eslint-disable-next-line no-await-in-loop -- each takes the project's next number
      await storeTask(db, halfway.id);
    }
    expect(await run(0)).toEqual({ deletedProjects: 0, deletedTasks: 0, ...NO_COMPANIES });
    // An earlier run started it, and was stopped.
    await db
      .update(project)
      .set({ deletionStartedAt: minutesAgo(1) })
      .where(eq(project.id, halfway.id));

    expect(await run()).toEqual({ deletedProjects: 2, deletedTasks: 27, ...NO_COMPANIES });
    // The one that was started goes first.
    const events = await auditEvents(db, { action: 'project_deleted' });
    expect(events.map(({ details }) => details)).toEqual([
      { projectKey: halfway.key },
      { projectKey: waiting.key },
    ]);
  });

  it('goes on with the others when one fails, and tries that one again at the next run', async () => {
    const stuck = await plannedProject(minutesAgo(30));
    const other = await plannedProject(minutesAgo(1));
    await storeTask(db, stuck.id);
    // Something in the database that refuses to delete a task.
    await db.execute(sql`
      create function refuse_test_deletion() returns trigger language plpgsql
      as $$ begin raise exception 'refused for the test'; end $$`);
    await db.execute(sql`
      create trigger refuse_test_deletion before delete on task
      for each row execute function refuse_test_deletion()`);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { summary, failure } = await plannedDeletions.run(ctx, {
        deadline: new Date(Date.now() + 60_000),
      });
      expect(summary).toEqual({ deletedProjects: 1, deletedTasks: 0, ...NO_COMPANIES });
      expect(failure).toContain("couldn't be deleted: 1");
      expect(logged).toHaveBeenCalledWith(expect.stringContaining(stuck.id), expect.anything());
    } finally {
      logged.mockRestore();
      await db.execute(sql`drop function refuse_test_deletion() cascade`);
    }
    expect(await db.select({ id: project.id }).from(project)).toEqual([{ id: stuck.id }]);
    expect(other.id).not.toBe(stuck.id);

    expect(await run()).toEqual({ deletedProjects: 1, deletedTasks: 1, ...NO_COMPANIES });
  });
});
