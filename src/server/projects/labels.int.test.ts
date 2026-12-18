/**
 * @file Integration tests for a project's labels (decision 0088): whoever
 * edits the project (the staff who manage projects, and its lead while they
 * work on it, through a company too) adds, changes, archives and restores
 * them, each change in the audit log and a change that changes nothing
 * without one; a new label's key comes from its name, unlike any key of the
 * project's labels, and never changes; a name is the project's once,
 * ignoring case; nobody else changes them, and nothing changes while signed
 * in as someone, in an archived project or while projects are off; a project
 * has at most `MAX_PROJECT_LABELS` in use and `MAX_PROJECT_LABELS_IN_ALL` in
 * all; each person's changes are rate-limited; and everyone who reads the
 * project lists them, those in use first. Which roles may do what is also in
 * the authorization matrix.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectCompany, projectLabel } from '@/db/schema';
import { firstRow } from '@/lib/defined';
import { MAX_PROJECT_LABELS, MAX_PROJECT_LABELS_IN_ALL } from '@/lib/input-rules';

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
  addProjectLabel,
  archiveProjectLabel,
  changeProjectLabel,
  listProjectLabels,
  restoreProjectLabel,
} from './labels';
import {
  companyPersonOf,
  ctx,
  db,
  signedInAs,
  staffMemberOf,
  storeLabel,
  storeProject,
  turnOnProjects,
} from './test-helpers';

/**
 * A label's row as stored now.
 *
 * @param projectId - Its project.
 * @param key - Its key.
 * @returns The row.
 */
async function storedLabel(projectId: string, key: string) {
  return firstRow(
    await db
      .select()
      .from(projectLabel)
      .where(and(eq(projectLabel.projectId, projectId), eq(projectLabel.key, key))),
    'the label',
  );
}

/**
 * Tries every change to a project's labels as someone.
 *
 * @param actor - Who tries them.
 * @param key - The project's key.
 * @param label - The key of a label of the project, in use.
 * @returns How each ended: `done`, or the code and message key of the service error.
 */
async function tryEveryChange(actor: Actor, key: string, label: string) {
  const changes: [string, () => Promise<unknown>][] = [
    ['add', () => addProjectLabel(ctx, actor, { project: key, name: 'Copy', tone: 'blue' })],
    [
      'change',
      () => changeProjectLabel(ctx, actor, { project: key, label, name: 'Visuals', tone: 'red' }),
    ],
    ['archive', () => archiveProjectLabel(ctx, actor, { project: key, label })],
    ['restore', () => restoreProjectLabel(ctx, actor, { project: key, label })],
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

/**
 * The same outcome of every change {@link tryEveryChange} tries.
 *
 * @param outcome - The outcome.
 * @returns It, for each change.
 */
function everyChange(outcome: string) {
  return { add: outcome, change: outcome, archive: outcome, restore: outcome };
}

beforeEach(async () => {
  await turnOnProjects();
});

describe('changing a project’s labels', () => {
  it('adds, changes, archives and restores one for a staff Admin, and records each change', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    expect(
      await addProjectLabel(ctx, admin, {
        project: found.key,
        name: ' Needs review ',
        tone: 'red',
      }),
    ).toEqual({ key: 'needs_review' });
    expect(await storedLabel(found.id, 'needs_review')).toMatchObject({
      name: 'Needs review',
      tone: 'red',
      archivedAt: null,
      createdBy: admin.id,
      updatedAt: null,
    });

    const ref = { project: found.key, label: 'needs_review' };
    expect(
      await changeProjectLabel(ctx, admin, { ...ref, name: 'Needs review', tone: 'red' }),
    ).toEqual({ changed: false });
    expect(
      await changeProjectLabel(ctx, admin, { ...ref, name: 'To check', tone: 'yellow' }),
    ).toEqual({ changed: true });
    // The key stays when the name changes.
    expect(await storedLabel(found.id, 'needs_review')).toMatchObject({
      name: 'To check',
      tone: 'yellow',
      updatedAt: expect.any(Date),
    });

    expect(await archiveProjectLabel(ctx, admin, ref)).toEqual({ changed: true, name: 'To check' });
    expect((await storedLabel(found.id, 'needs_review')).archivedAt).toEqual(expect.any(Date));
    expect(await archiveProjectLabel(ctx, admin, ref)).toEqual({
      changed: false,
      name: 'To check',
    });
    expect(await restoreProjectLabel(ctx, admin, ref)).toEqual({ changed: true, name: 'To check' });
    expect((await storedLabel(found.id, 'needs_review')).archivedAt).toBeNull();
    expect(await restoreProjectLabel(ctx, admin, ref)).toEqual({
      changed: false,
      name: 'To check',
    });

    const base = { actorUserId: admin.id, targetUserId: null, companyId: null };
    const label = { project: found.key, label: 'needs_review' };
    expect(await auditEvents(db, { actionLike: 'project_label_%' })).toEqual([
      {
        ...base,
        action: 'project_label_added',
        details: { ...label, name: 'Needs review', tone: 'red' },
      },
      {
        ...base,
        action: 'project_label_changed',
        details: {
          ...label,
          from: { name: 'Needs review', tone: 'red' },
          to: { name: 'To check', tone: 'yellow' },
        },
      },
      { ...base, action: 'project_label_archived', details: { ...label, name: 'To check' } },
      { ...base, action: 'project_label_restored', details: { ...label, name: 'To check' } },
    ]);
  });

  it('gives a new label a key no label of the project has had, and other projects keep theirs', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    // An archived label keeps its key, and so does one renamed since.
    await storeLabel(found.id, { key: 'design', name: 'Visuals', archivedAt: new Date() });
    expect(
      await addProjectLabel(ctx, manager, { project: found.key, name: 'Design', tone: 'grey' }),
    ).toEqual({ key: 'design_2' });
    expect(
      await addProjectLabel(ctx, manager, { project: found.key, name: 'Design!', tone: 'grey' }),
    ).toEqual({ key: 'design_3' });

    const other = await storeProject();
    expect(
      await addProjectLabel(ctx, manager, { project: other.key, name: 'Design', tone: 'grey' }),
    ).toEqual({ key: 'design' });
  });

  it('refuses a name another label of the project has, in any capitals, archived ones too', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    await storeLabel(found.id, { key: 'design', name: 'Design' });
    await storeLabel(found.id, { key: 'copy', name: 'Copy', archivedAt: new Date() });
    const nameTaken = { code: 'invalid', key: 'errors.projects.labels.nameTaken' };
    await expect(
      addProjectLabel(ctx, manager, { project: found.key, name: 'DESIGN', tone: 'grey' }),
    ).rejects.toMatchObject(nameTaken);
    await expect(
      addProjectLabel(ctx, manager, { project: found.key, name: 'copy', tone: 'grey' }),
    ).rejects.toMatchObject(nameTaken);
    await expect(
      changeProjectLabel(ctx, manager, {
        project: found.key,
        label: 'design',
        name: 'Copy',
        tone: 'grey',
      }),
    ).rejects.toMatchObject(nameTaken);
    // Its own name in other capitals is fine.
    expect(
      await changeProjectLabel(ctx, manager, {
        project: found.key,
        label: 'design',
        name: 'DESIGN',
        tone: 'grey',
      }),
    ).toEqual({ changed: true });
    expect(await auditEvents(db, { actionLike: 'project_label_%' })).toHaveLength(1);
  });

  it('lets the lead change them while they work on it, through a company too', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    await storeLabel(found.id);
    expect(await tryEveryChange(work.person, found.key, 'design')).toEqual(everyChange('done'));
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.projectId, found.id));
    expect(await tryEveryChange(work.person, found.key, 'design')).toEqual(
      everyChange('forbidden errors.forbidden'),
    );
  });

  it('refuses whoever works on it or follows it without leading it, and other projects’ readers', async () => {
    const found = await storeProject();
    await storeLabel(found.id);
    const readers = [
      await staffMemberOf(found.id, 'support'),
      await staffMemberOf(found.id, 'finance'),
      (await companyPersonOf(found.id, 'work', 'client')).person,
      (await companyPersonOf(found.id, 'follow', 'admin')).person,
      (await companyPersonOf(found.id, 'work', 'watcher')).person,
    ];
    expect(
      await inSequence(readers, async (reader) => tryEveryChange(reader, found.key, 'design')),
    ).toEqual(readers.map(() => everyChange('forbidden errors.forbidden')));
    expect(await tryEveryChange(await staffActor(db, 'support'), found.key, 'design')).toEqual(
      everyChange('not_found errors.notFound'),
    );
    expect(await auditEvents(db, { actionLike: 'project_label_%' })).toEqual([]);
  });

  it('refuses every change while signed in as someone, in an archived project and while projects are off', async () => {
    const found = await storeProject();
    await storeLabel(found.id);
    const manager = await staffActor(db, 'manager');
    const admin = await staffActor(db, 'platform_admin');
    expect(await tryEveryChange(signedInAs(manager, admin), found.key, 'design')).toEqual(
      everyChange('signed_in_as errors.impersonation.changesOff'),
    );
    await db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, found.id));
    expect(await tryEveryChange(manager, found.key, 'design')).toEqual(
      everyChange('invalid errors.projects.archived'),
    );
    await db.update(project).set({ archivedAt: null }).where(eq(project.id, found.id));
    await saveSettings(db, { 'projects.enabled': false });
    expect(await tryEveryChange(manager, found.key, 'design')).toEqual(
      everyChange('not_found errors.notFound'),
    );
    expect(await db.select().from(projectLabel)).toHaveLength(1);
    expect(await auditEvents(db, { actionLike: 'project_label_%' })).toEqual([]);
  });

  it('finds no label of another project, nor one that does not exist', async () => {
    const found = await storeProject();
    await storeLabel((await storeProject()).id, { key: 'elsewhere', name: 'Elsewhere' });
    const manager = await staffActor(db, 'manager');
    expect(await tryEveryChange(manager, found.key, 'elsewhere')).toMatchObject({
      change: 'not_found errors.notFound',
      archive: 'not_found errors.notFound',
      restore: 'not_found errors.notFound',
    });
    await expect(
      archiveProjectLabel(ctx, manager, { project: found.key, label: 'Not a key!' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses every change past the person’s limit, before anything is checked under the lock', async () => {
    const found = await storeProject();
    await storeLabel(found.id);
    const manager = await staffActor(db, 'manager');
    await fillRateLimitBucket(
      db,
      `project-content-change:user:${manager.id}`,
      RATE_LIMITS.projectContentChangesPerUser.limit,
    );
    expect(await tryEveryChange(manager, found.key, 'design')).toEqual(
      everyChange('rate_limited errors.tooManyAttempts'),
    );
    expect(await db.select().from(projectLabel)).toHaveLength(1);
    expect(await auditEvents(db, { actionLike: 'project_label_%' })).toEqual([]);

    // The limit is the person's own: a colleague still changes them.
    const colleague = await staffActor(db, 'manager');
    expect(await tryEveryChange(colleague, found.key, 'design')).toEqual(everyChange('done'));
  });

  it('refuses a name or tone that isn’t valid', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    await Promise.all(
      [
        { name: '  ', tone: 'grey' },
        { name: 'a'.repeat(41), tone: 'grey' },
        { name: 'See adiutor.dev', tone: 'grey' },
        { name: 'Two\nlines', tone: 'grey' },
        { name: 'Design', tone: 'danger' },
      ].map((input) =>
        expect(
          addProjectLabel(ctx, manager, { project: found.key, ...input }),
        ).rejects.toBeInstanceOf(ZodError),
      ),
    );
    expect(await db.select().from(projectLabel)).toEqual([]);
  });
});

describe('the labels’ limit', () => {
  it(`keeps at most ${MAX_PROJECT_LABELS} in use, counting archived ones out`, async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    await db.insert(projectLabel).values(
      Array.from({ length: MAX_PROJECT_LABELS }, (_, index) => ({
        projectId: found.id,
        key: `label_${index + 1}`,
        name: `Label ${index + 1}`,
      })),
    );
    const tooMany = {
      code: 'invalid',
      key: 'errors.projects.labels.tooMany',
      values: { maximum: MAX_PROJECT_LABELS },
    };
    await expect(
      addProjectLabel(ctx, manager, { project: found.key, name: 'Design', tone: 'grey' }),
    ).rejects.toMatchObject(tooMany);

    await archiveProjectLabel(ctx, manager, { project: found.key, label: 'label_1' });
    await addProjectLabel(ctx, manager, { project: found.key, name: 'Design', tone: 'grey' });
    await expect(
      restoreProjectLabel(ctx, manager, { project: found.key, label: 'label_1' }),
    ).rejects.toMatchObject(tooMany);
    expect((await storedLabel(found.id, 'label_1')).archivedAt).toEqual(expect.any(Date));

    // Another project's labels don't count.
    const other = await storeProject();
    await addProjectLabel(ctx, manager, { project: other.key, name: 'Design', tone: 'grey' });
  });
});

describe('the labels’ limit in all', () => {
  it(`keeps at most ${MAX_PROJECT_LABELS_IN_ALL} in all, counting archived ones in, before those in use`, async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    // As many in use as a project may have, and archived ones up to the limit in all.
    await db.insert(projectLabel).values(
      Array.from({ length: MAX_PROJECT_LABELS_IN_ALL }, (_, index) => ({
        projectId: found.id,
        key: `label_${index + 1}`,
        name: `Label ${index + 1}`,
        archivedAt: index < MAX_PROJECT_LABELS ? null : new Date('2026-12-01T10:00:00Z'),
      })),
    );
    const tooManyInAll = {
      code: 'invalid',
      key: 'errors.projects.labels.tooManyInAll',
      values: { maximum: MAX_PROJECT_LABELS_IN_ALL },
    };
    await expect(
      addProjectLabel(ctx, manager, { project: found.key, name: 'Design', tone: 'grey' }),
    ).rejects.toMatchObject(tooManyInAll);

    // Archiving one doesn't make room for a new one, but restoring an archived one adds no row.
    await archiveProjectLabel(ctx, manager, { project: found.key, label: 'label_1' });
    await expect(
      addProjectLabel(ctx, manager, { project: found.key, name: 'Design', tone: 'grey' }),
    ).rejects.toMatchObject(tooManyInAll);
    expect(
      await restoreProjectLabel(ctx, manager, {
        project: found.key,
        label: `label_${MAX_PROJECT_LABELS_IN_ALL}`,
      }),
    ).toMatchObject({ changed: true });
    expect(await db.$count(projectLabel, eq(projectLabel.projectId, found.id))).toBe(
      MAX_PROJECT_LABELS_IN_ALL,
    );

    // Another project's labels don't count.
    const other = await storeProject();
    await addProjectLabel(ctx, manager, { project: other.key, name: 'Design', tone: 'grey' });
  });
});

describe('listing a project’s labels', () => {
  it('lists those in use first, then the archived ones, each by name, to every reader', async () => {
    const found = await storeProject();
    await storeLabel(found.id, { key: 'qa', name: 'QA', tone: 'green' });
    await storeLabel(found.id, { key: 'copy', name: 'copy', tone: 'blue' });
    await storeLabel(found.id, { key: 'old', name: 'Archived', archivedAt: new Date() });
    await storeLabel(found.id, { key: 'design', name: 'Design', tone: 'purple' });
    await storeLabel((await storeProject()).id, { key: 'elsewhere', name: 'Elsewhere' });

    const expected = [
      { key: 'copy', name: 'copy', tone: 'blue', archived: false },
      { key: 'design', name: 'Design', tone: 'purple', archived: false },
      { key: 'qa', name: 'QA', tone: 'green', archived: false },
      { key: 'old', name: 'Archived', tone: 'grey', archived: true },
    ];
    const watcher = (await companyPersonOf(found.id, 'work', 'watcher')).person;
    const readers = [
      await staffActor(db, 'platform_admin'),
      await staffMemberOf(found.id, 'support'),
      watcher,
      // While signed in as someone, a staff member reads it as that person.
      signedInAs(watcher, await staffActor(db, 'platform_admin')),
    ];
    expect(
      await inSequence(readers, async (reader) => listProjectLabels(ctx, reader, found.key)),
    ).toEqual(readers.map(() => expected));
  });

  it('is not found for someone who doesn’t read the project, and while projects are off', async () => {
    const found = await storeProject();
    await storeLabel(found.id);
    await expect(
      listProjectLabels(ctx, await staffActor(db, 'finance'), found.key),
    ).rejects.toMatchObject({ code: 'not_found' });
    await saveSettings(db, { 'projects.enabled': false });
    await expect(
      listProjectLabels(ctx, await staffActor(db, 'manager'), found.key),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
