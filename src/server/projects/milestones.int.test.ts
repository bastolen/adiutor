/**
 * @file Integration tests for a project's milestones (decision 0088): whoever
 * edits the project (the staff who manage projects, and its lead while they
 * work on it, through a company too) adds, changes, closes and reopens them,
 * each change in the audit log and a change that changes nothing without
 * one; nobody else does, nothing changes while signed in as someone, in an
 * archived project or while projects are off; a project has at most
 * `MAX_PROJECT_MILESTONES` open and `MAX_PROJECT_MILESTONES_IN_ALL` in all;
 * each person's changes are rate-limited; everyone who reads the project
 * lists them, the open ones first; and a project's overview reads its open
 * ones and the ones closed most recently. Which roles may do what is also in
 * the authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectCompany, projectMilestone } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_PROJECT_MILESTONES, MAX_PROJECT_MILESTONES_IN_ALL } from '@/lib/input-rules';

import {
  auditEvents,
  fillRateLimitBucket,
  inSequence,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { RATE_LIMITS } from '../rate-limit';
import {
  addProjectMilestone,
  changeProjectMilestone,
  closeProjectMilestone,
  listProjectMilestones,
  milestonesForOverview,
  reopenProjectMilestone,
} from './milestones';
import {
  companyPersonOf,
  ctx,
  db,
  signedInAs,
  staffMemberOf,
  storeMilestone,
  storeProject,
  turnOnProjects,
} from './test-helpers';

/** A milestone as its form sends it. */
const LAUNCH = { name: 'Launch', description: '', due: '' };

/**
 * A milestone's row as stored now.
 *
 * @param id - The milestone.
 * @returns The row.
 */
async function storedMilestone(id: string) {
  return firstRow(
    await db.select().from(projectMilestone).where(eq(projectMilestone.id, id)),
    'the milestone',
  );
}

/**
 * Tries every change to a project's milestones as someone.
 *
 * @param actor - Who tries them.
 * @param key - The project's key.
 * @param milestone - A milestone of the project.
 * @returns How each ended: `done`, or the code and message key of the service error.
 */
async function tryEveryChange(actor: Actor, key: string, milestone: string) {
  const changes: [string, () => Promise<unknown>][] = [
    ['add', () => addProjectMilestone(ctx, actor, { project: key, ...LAUNCH })],
    [
      'change',
      () => changeProjectMilestone(ctx, actor, { project: key, milestone, ...LAUNCH, name: 'X' }),
    ],
    ['close', () => closeProjectMilestone(ctx, actor, { project: key, milestone })],
    ['reopen', () => reopenProjectMilestone(ctx, actor, { project: key, milestone })],
  ];
  // One after the other, as a person would make them: each may change what the next finds.
  const outcomes = await inSequence(changes, async ([name, run]) => {
    try {
      await run();
      return [name, 'done'];
    } catch (error) {
      return [
        name,
        error instanceof Error && 'code' in error && 'key' in error
          ? `${String(error.code)} ${String(error.key)}`
          : String(error),
      ];
    }
  });
  return Object.fromEntries(outcomes);
}

beforeEach(async () => {
  await turnOnProjects();
});

describe('changing a project’s milestones', () => {
  it('adds, changes, closes and reopens one for a Manager, and records each change', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    const { id } = await addProjectMilestone(ctx, manager, {
      project: found.key,
      name: ' Launch ',
      description: ' The site goes live. ',
      due: '2027-03-01',
    });
    expect(await storedMilestone(id)).toMatchObject({
      projectId: found.id,
      name: 'Launch',
      description: 'The site goes live.',
      dueOn: '2027-03-01',
      closedAt: null,
      createdBy: manager.id,
      updatedAt: null,
    });

    const same = { project: found.key, milestone: id, name: 'Launch', due: '2027-03-01' };
    expect(
      await changeProjectMilestone(ctx, manager, { ...same, description: 'The site goes live.' }),
    ).toEqual({ changed: false });
    expect(
      await changeProjectMilestone(ctx, manager, {
        ...same,
        name: 'Go live',
        description: 'The site goes live.',
        due: '',
      }),
    ).toEqual({ changed: true });
    expect(
      await changeProjectMilestone(ctx, manager, {
        ...same,
        name: 'Go live',
        description: '',
        due: '',
      }),
    ).toEqual({ changed: true });
    expect(await storedMilestone(id)).toMatchObject({
      name: 'Go live',
      description: '',
      dueOn: null,
      updatedAt: expect.any(Date),
    });

    const ref = { project: found.key, milestone: id };
    expect(await closeProjectMilestone(ctx, manager, ref)).toEqual({
      changed: true,
      name: 'Go live',
    });
    expect((await storedMilestone(id)).closedAt).toEqual(expect.any(Date));
    expect(await closeProjectMilestone(ctx, manager, ref)).toEqual({
      changed: false,
      name: 'Go live',
    });
    expect(await reopenProjectMilestone(ctx, manager, ref)).toEqual({
      changed: true,
      name: 'Go live',
    });
    expect((await storedMilestone(id)).closedAt).toBeNull();
    expect(await reopenProjectMilestone(ctx, manager, ref)).toEqual({
      changed: false,
      name: 'Go live',
    });

    const base = { actorUserId: manager.id, targetUserId: null, companyId: null };
    expect(await auditEvents(db, { actionLike: 'project_milestone_%' })).toEqual([
      {
        ...base,
        action: 'project_milestone_added',
        details: { project: found.key, milestone: id, name: 'Launch', due: '2027-03-01' },
      },
      {
        ...base,
        action: 'project_milestone_changed',
        details: {
          project: found.key,
          milestone: id,
          from: { name: 'Launch', due: '2027-03-01' },
          to: { name: 'Go live', due: null },
        },
      },
      {
        ...base,
        action: 'project_milestone_changed',
        details: {
          project: found.key,
          milestone: id,
          from: { name: 'Go live', due: null },
          to: { name: 'Go live', due: null },
          description: true,
        },
      },
      {
        ...base,
        action: 'project_milestone_closed',
        details: { project: found.key, milestone: id, name: 'Go live' },
      },
      {
        ...base,
        action: 'project_milestone_reopened',
        details: { project: found.key, milestone: id, name: 'Go live' },
      },
    ]);
  });

  it('lets the lead change them while they work on it, through a company too', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'client');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    const milestone = await storeMilestone(found.id);
    expect(await tryEveryChange(work.person, found.key, milestone.id)).toEqual({
      add: 'done',
      change: 'done',
      close: 'done',
      reopen: 'done',
    });
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.projectId, found.id));
    expect(await tryEveryChange(work.person, found.key, milestone.id)).toEqual({
      add: 'forbidden errors.forbidden',
      change: 'forbidden errors.forbidden',
      close: 'forbidden errors.forbidden',
      reopen: 'forbidden errors.forbidden',
    });
  });

  it('refuses whoever works on it or follows it without leading it, and other projects’ readers', async () => {
    const found = await storeProject();
    const milestone = await storeMilestone(found.id);
    const refused = {
      add: 'forbidden errors.forbidden',
      change: 'forbidden errors.forbidden',
      close: 'forbidden errors.forbidden',
      reopen: 'forbidden errors.forbidden',
    };
    const readers = [
      await staffMemberOf(found.id, 'support'),
      await staffMemberOf(found.id, 'finance'),
      (await companyPersonOf(found.id, 'work', 'admin')).person,
      (await companyPersonOf(found.id, 'follow', 'admin')).person,
      (await companyPersonOf(found.id, 'work', 'watcher')).person,
    ];
    expect(
      await inSequence(readers, async (reader) => tryEveryChange(reader, found.key, milestone.id)),
    ).toEqual(readers.map(() => refused));
    const outsider = await staffActor(db, 'support');
    expect(await tryEveryChange(outsider, found.key, milestone.id)).toEqual({
      add: 'not_found errors.notFound',
      change: 'not_found errors.notFound',
      close: 'not_found errors.notFound',
      reopen: 'not_found errors.notFound',
    });
    expect(await auditEvents(db, { actionLike: 'project_milestone_%' })).toEqual([]);
  });

  it('refuses every change while signed in as someone, in an archived project and while projects are off', async () => {
    const found = await storeProject();
    const milestone = await storeMilestone(found.id);
    const admin = await staffActor(db, 'platform_admin');
    const manager = await staffActor(db, 'manager');
    expect(await tryEveryChange(signedInAs(manager, admin), found.key, milestone.id)).toEqual({
      add: 'signed_in_as errors.impersonation.changesOff',
      change: 'signed_in_as errors.impersonation.changesOff',
      close: 'signed_in_as errors.impersonation.changesOff',
      reopen: 'signed_in_as errors.impersonation.changesOff',
    });
    await db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, found.id));
    expect(await tryEveryChange(manager, found.key, milestone.id)).toEqual({
      add: 'invalid errors.projects.archived',
      change: 'invalid errors.projects.archived',
      close: 'invalid errors.projects.archived',
      reopen: 'invalid errors.projects.archived',
    });
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, found.id));
    await saveSettings(db, { 'projects.enabled': false });
    expect(await tryEveryChange(manager, found.key, milestone.id)).toEqual({
      add: 'not_found errors.notFound',
      change: 'not_found errors.notFound',
      close: 'not_found errors.notFound',
      reopen: 'not_found errors.notFound',
    });
    expect(await db.select().from(projectMilestone)).toHaveLength(1);
    expect(await auditEvents(db, { actionLike: 'project_milestone_%' })).toEqual([]);
  });

  it('finds no milestone of another project, nor one that does not exist', async () => {
    const found = await storeProject();
    const other = await storeMilestone((await storeProject()).id);
    const manager = await staffActor(db, 'manager');
    expect(await tryEveryChange(manager, found.key, other.id)).toMatchObject({
      change: 'not_found errors.notFound',
      close: 'not_found errors.notFound',
      reopen: 'not_found errors.notFound',
    });
    await expect(
      closeProjectMilestone(ctx, manager, { project: found.key, milestone: 'not-an-id' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect((await storedMilestone(other.id)).name).toBe('Launch');
  });

  it('refuses every change past the person’s limit, before anything is checked under the lock', async () => {
    const found = await storeProject();
    const milestone = await storeMilestone(found.id);
    const manager = await staffActor(db, 'manager');
    await fillRateLimitBucket(
      db,
      `project-content-change:user:${manager.id}`,
      RATE_LIMITS.projectContentChangesPerUser.limit,
    );
    expect(await tryEveryChange(manager, found.key, milestone.id)).toEqual({
      add: 'rate_limited errors.tooManyAttempts',
      change: 'rate_limited errors.tooManyAttempts',
      close: 'rate_limited errors.tooManyAttempts',
      reopen: 'rate_limited errors.tooManyAttempts',
    });
    expect(await db.select().from(projectMilestone)).toHaveLength(1);
    expect(await auditEvents(db, { actionLike: 'project_milestone_%' })).toEqual([]);

    // The limit is the person's own: a colleague still changes them.
    const colleague = await staffActor(db, 'manager');
    expect(await tryEveryChange(colleague, found.key, milestone.id)).toEqual({
      add: 'done',
      change: 'done',
      close: 'done',
      reopen: 'done',
    });
  });

  it('refuses a name, description or due date that isn’t valid', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    await Promise.all(
      [
        { ...LAUNCH, name: '  ' },
        { ...LAUNCH, name: 'a'.repeat(61) },
        { ...LAUNCH, name: 'Launch on adiutor.dev' },
        { ...LAUNCH, description: 'Two\nlines' },
        { ...LAUNCH, description: 'a'.repeat(201) },
        { ...LAUNCH, due: '2027-02-30' },
        { ...LAUNCH, due: '2100-01-01' },
      ].map((input) =>
        expect(
          addProjectMilestone(ctx, manager, { project: found.key, ...input }),
        ).rejects.toBeInstanceOf(ZodError),
      ),
    );
    expect(await db.select().from(projectMilestone)).toEqual([]);
  });
});

describe('the open milestones’ limit', () => {
  it(`keeps at most ${MAX_PROJECT_MILESTONES} open, counting closed ones out`, async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    await db.insert(projectMilestone).values(
      Array.from({ length: MAX_PROJECT_MILESTONES }, (_, index) => ({
        projectId: found.id,
        name: `Milestone ${index + 1}`,
      })),
    );
    const tooMany = {
      code: 'invalid',
      key: 'errors.projects.milestones.tooMany',
      values: { maximum: MAX_PROJECT_MILESTONES },
    };
    await expect(
      addProjectMilestone(ctx, manager, { project: found.key, ...LAUNCH }),
    ).rejects.toMatchObject(tooMany);

    const first = firstRow(
      await db
        .select({ id: projectMilestone.id })
        .from(projectMilestone)
        .where(eq(projectMilestone.name, 'Milestone 1')),
      'the first milestone',
    );
    await closeProjectMilestone(ctx, manager, { project: found.key, milestone: first.id });
    await addProjectMilestone(ctx, manager, { project: found.key, ...LAUNCH });
    await expect(
      reopenProjectMilestone(ctx, manager, { project: found.key, milestone: first.id }),
    ).rejects.toMatchObject(tooMany);
    expect((await storedMilestone(first.id)).closedAt).toEqual(expect.any(Date));

    // Another project's open milestones don't count.
    const other = await storeProject();
    await addProjectMilestone(ctx, manager, { project: other.key, ...LAUNCH });
  });
});

describe('the milestones’ limit in all', () => {
  it(`keeps at most ${MAX_PROJECT_MILESTONES_IN_ALL} in all, counting closed ones in, before the open ones`, async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    const closedAt = new Date('2026-12-01T10:00:00Z');
    // As many open as a project may have, and closed ones up to the limit in all.
    await db.insert(projectMilestone).values(
      Array.from({ length: MAX_PROJECT_MILESTONES_IN_ALL }, (_, index) => ({
        projectId: found.id,
        name: `Milestone ${index + 1}`,
        closedAt: index < MAX_PROJECT_MILESTONES ? null : closedAt,
      })),
    );
    const tooManyInAll = {
      code: 'invalid',
      key: 'errors.projects.milestones.tooManyInAll',
      values: { maximum: MAX_PROJECT_MILESTONES_IN_ALL },
    };
    await expect(
      addProjectMilestone(ctx, manager, { project: found.key, ...LAUNCH }),
    ).rejects.toMatchObject(tooManyInAll);

    // Closing one doesn't make room for a new one, but reopening a closed one adds no row.
    /**
     * Finds one of the milestones stored above by its name.
     *
     * @param name - Its name.
     * @returns Its ID.
     */
    const named = async (name: string) =>
      firstRow(
        await db
          .select({ id: projectMilestone.id })
          .from(projectMilestone)
          .where(eq(projectMilestone.name, name)),
        name,
      );
    const open = await named('Milestone 1');
    const closed = await named(`Milestone ${MAX_PROJECT_MILESTONES_IN_ALL}`);
    await closeProjectMilestone(ctx, manager, { project: found.key, milestone: open.id });
    await expect(
      addProjectMilestone(ctx, manager, { project: found.key, ...LAUNCH }),
    ).rejects.toMatchObject(tooManyInAll);
    expect(
      await reopenProjectMilestone(ctx, manager, { project: found.key, milestone: closed.id }),
    ).toMatchObject({ changed: true });
    expect(await db.$count(projectMilestone, eq(projectMilestone.projectId, found.id))).toBe(
      MAX_PROJECT_MILESTONES_IN_ALL,
    );

    // Another project's milestones don't count.
    const other = await storeProject();
    await addProjectMilestone(ctx, manager, { project: other.key, ...LAUNCH });
  });
});

describe('listing a project’s milestones', () => {
  it('lists the open ones first, then the closed ones, each by due date and name, to every reader', async () => {
    const found = await storeProject();
    const closedAt = new Date('2026-12-01T10:00:00Z');
    const stored = {
      later: await storeMilestone(found.id, { name: 'Beta', dueOn: '2027-06-01' }),
      undated: await storeMilestone(found.id, { name: 'Afterwards' }),
      sooner: await storeMilestone(found.id, {
        name: 'Alpha',
        description: 'The first look.',
        dueOn: '2027-01-15',
      }),
      sameDay: await storeMilestone(found.id, { name: 'alpha two', dueOn: '2027-01-15' }),
      closed: await storeMilestone(found.id, { name: 'Kickoff', dueOn: '2026-11-01', closedAt }),
      closedUndated: await storeMilestone(found.id, { name: 'Discovery', closedAt }),
    };
    await storeMilestone((await storeProject()).id, { name: 'Another project’s' });

    const expected = [
      {
        id: stored.sooner.id,
        name: 'Alpha',
        description: 'The first look.',
        dueOn: '2027-01-15',
        closedAt: null,
      },
      {
        id: stored.sameDay.id,
        name: 'alpha two',
        description: '',
        dueOn: '2027-01-15',
        closedAt: null,
      },
      { id: stored.later.id, name: 'Beta', description: '', dueOn: '2027-06-01', closedAt: null },
      { id: stored.undated.id, name: 'Afterwards', description: '', dueOn: null, closedAt: null },
      { id: stored.closed.id, name: 'Kickoff', description: '', dueOn: '2026-11-01', closedAt },
      { id: stored.closedUndated.id, name: 'Discovery', description: '', dueOn: null, closedAt },
    ];
    const watcher = (await companyPersonOf(found.id, 'follow', 'watcher')).person;
    const readers = [
      await staffActor(db, 'manager'),
      await staffMemberOf(found.id, 'finance'),
      watcher,
      // While signed in as someone, a staff member reads it as that person.
      signedInAs(watcher, await staffActor(db, 'platform_admin')),
    ];
    expect(
      await inSequence(readers, async (reader) => listProjectMilestones(ctx, reader, found.key)),
    ).toEqual(readers.map(() => expected));
  });

  it('is not found for someone who doesn’t read the project, and while projects are off', async () => {
    const found = await storeProject();
    await storeMilestone(found.id);
    await expect(
      listProjectMilestones(ctx, await staffActor(db, 'support'), found.key),
    ).rejects.toMatchObject({ code: 'not_found' });
    await saveSettings(db, { 'projects.enabled': false });
    await expect(
      listProjectMilestones(ctx, await staffActor(db, 'platform_admin'), found.key),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('reading a project’s milestones for its overview', () => {
  it('reads the open ones in the project’s order and the ones closed most recently, with how many are closed', async () => {
    const found = await storeProject();
    const later = await storeMilestone(found.id, { name: 'Beta', dueOn: '2027-06-01' });
    const sooner = await storeMilestone(found.id, { name: 'Alpha', dueOn: '2027-01-15' });
    const closed = await inSequence([3, 1, 2], (day) =>
      storeMilestone(found.id, {
        name: `Closed ${day}`,
        closedAt: new Date(`2026-12-0${day}T10:00:00Z`),
      }),
    );
    await storeMilestone((await storeProject()).id, { name: 'Another project’s' });
    await storeMilestone((await storeProject()).id, {
      name: 'Another project’s closed',
      closedAt: new Date('2026-12-09T10:00:00Z'),
    });

    const read = await milestonesForOverview(db, found.id, 2);
    expect(read.open.map(({ id }) => id)).toEqual([sooner.id, later.id]);
    expect(read.closed.map(({ name }) => name)).toEqual(['Closed 3', 'Closed 2']);
    expect(read.closedTotal).toBe(3);
    expect(read.closed[0]).toEqual({
      id: closed[0]?.id,
      name: 'Closed 3',
      description: '',
      dueOn: null,
      closedAt: new Date('2026-12-03T10:00:00Z'),
    });
  });
});
