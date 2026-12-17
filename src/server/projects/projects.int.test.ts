/**
 * @file Integration tests for creating and changing projects (decision
 * 0088): staff Admins and Managers create a project with a key no project
 * has had and request numbers don't start with (and the prefix refuses a
 * project's key, also at the same moment), rename it, choose a lead who
 * works on it and archive or restore it; the lead and those staff edit its
 * description; an archived project refuses every change but being restored;
 * every change is in the audit log; nothing changes while signed in as
 * someone or while projects are off. Which roles may do what is also in the
 * authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, projectCompany } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import {
  atTheSameMoment,
  auditEvents,
  inSequence,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import { setRequestPrefix } from '../people/staff';
import {
  addProjectMember,
  changeCompanyLevel,
  giveCompanyAccess,
  removeCompanyAccess,
  removeProjectMember,
} from './people';
import {
  archiveProject,
  createProject,
  describeProject,
  lockProjectKeys,
  renameProject,
  restoreProject,
  setProjectLead,
} from './projects';
import { getProjectsEnabled, setProjectsEnabled } from './setting';
import {
  companyPersonOf,
  ctx,
  db,
  signedInAs,
  staffMemberOf,
  storeProject,
  turnOnProjects,
} from './test-helpers';

/**
 * A project's row as stored now.
 *
 * @param id - The project.
 * @returns The row.
 */
async function storedProject(id: string) {
  return firstRow(await db.select().from(project).where(eq(project.id, id)), 'the project');
}

beforeEach(async () => {
  await turnOnProjects();
});

describe('creating a project', () => {
  it('keeps links to the staff’s pages in its description as their text only', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const key = 'LINKS';
    await createProject(ctx, admin, {
      name: 'Website',
      key,
      description: `See [Ann](${ctx.baseUrl}/admin/users/1).`,
    });
    const [stored] = await db.select().from(project).where(eq(project.key, key));
    expect(stored?.description).toBe('See Ann.');
  });

  it('stores it with its key in capitals, and records it', async () => {
    const admin = await staffActor(db, 'platform_admin');
    expect(
      await createProject(ctx, admin, { name: ' Website ', key: ' web ', description: '**New**' }),
    ).toEqual({ key: 'WEB' });
    const [stored] = await db.select().from(project).where(eq(project.key, 'WEB'));
    expect(stored).toMatchObject({
      name: 'Website',
      description: '**New**',
      descriptionFormat: 'markdown',
      createdBy: admin.id,
      leadId: null,
      archivedAt: null,
    });
    expect(await auditEvents(db, { action: 'project_created' })).toEqual([
      {
        action: 'project_created',
        actorUserId: admin.id,
        targetUserId: null,
        companyId: null,
        details: { project: 'WEB', name: 'Website' },
      },
    ]);
  });

  it('lets a Manager create one too, and nobody else', async () => {
    const manager = await staffActor(db, 'manager');
    await createProject(ctx, manager, { name: 'App', key: 'APP', description: '' });
    await Promise.all(
      (['support', 'finance'] as const).map(async (role) =>
        expect(
          createProject(ctx, await staffActor(db, role), { name: 'X', key: 'XY', description: '' }),
        ).rejects.toMatchObject({ code: 'forbidden' }),
      ),
    );
    const work = await companyPersonOf((await storeProject()).id, 'work', 'admin');
    await expect(
      createProject(ctx, work.person, { name: 'X', key: 'XY', description: '' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses a key another project has or had, and one that is not a key', async () => {
    await storeProject({ key: 'OLD', archivedAt: new Date() });
    const admin = await staffActor(db, 'platform_admin');
    await expect(
      createProject(ctx, admin, { name: 'Old again', key: 'old', description: '' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.keyTaken' });
    await Promise.all(
      ['A', '1AB', 'AB-1', 'ABCDEFGHIJK', 'ÄB'].map((key) =>
        expect(
          createProject(ctx, admin, { name: 'X', key, description: '' }),
        ).rejects.toBeInstanceOf(ZodError),
      ),
    );
  });

  it('refuses the prefix of request numbers as a key, and the prefix refuses a key', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await expect(
      createProject(ctx, admin, { name: 'Support', key: 'ad', description: '' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.keyIsPrefix' });
    await createProject(ctx, admin, { name: 'Website', key: 'WEB', description: '' });
    await expect(setRequestPrefix(ctx, admin, 'web')).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.projects.prefixIsKey',
    });
    expect(await setRequestPrefix(ctx, admin, 'HELP')).toBe('HELP');
    await expect(
      createProject(ctx, admin, { name: 'Help', key: 'HELP', description: '' }),
    ).rejects.toMatchObject({ key: 'errors.projects.keyIsPrefix' });
    expect(await createProject(ctx, admin, { name: 'Ad', key: 'AD', description: '' })).toEqual({
      key: 'AD',
    });
  });

  it('makes a new prefix wait for a new key, so it sees the key', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        await lockProjectKeys(tx);
        await tx.insert(project).values({ key: 'RACE', name: 'Race' });
      },
      () => setRequestPrefix(ctx, admin, 'RACE'),
    );
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.projects.prefixIsKey' },
    });
  });

  it('refuses while signed in as someone and while projects are off', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const other = await staffActor(db, 'platform_admin');
    await expect(
      createProject(ctx, signedInAs(admin, other), { name: 'X', key: 'XY', description: '' }),
    ).rejects.toMatchObject({ code: 'signed_in_as' });
    await saveSettings(db, { 'projects.enabled': false });
    await expect(
      createProject(ctx, admin, { name: 'X', key: 'XY', description: '' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await db.select().from(project)).toEqual([]);
  });
});

describe('renaming a project', () => {
  it('renames it for the staff who manage projects, and records from and to', async () => {
    const found = await storeProject({ name: 'Website' });
    const manager = await staffActor(db, 'manager');
    expect(await renameProject(ctx, manager, { project: found.key, name: 'Web shop' })).toEqual({
      changed: true,
    });
    expect(await renameProject(ctx, manager, { project: found.key, name: 'Web shop' })).toEqual({
      changed: false,
    });
    expect((await storedProject(found.id)).name).toBe('Web shop');
    expect(await auditEvents(db, { action: 'project_changed' })).toEqual([
      expect.objectContaining({
        actorUserId: manager.id,
        details: { project: found.key, from: { name: 'Website' }, to: { name: 'Web shop' } },
      }),
    ]);
  });

  it('refuses the lead and those who work on it, and an archived project', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    const support = await staffMemberOf(found.id, 'support');
    await Promise.all(
      [work.person, support].map((actor) =>
        expect(renameProject(ctx, actor, { project: found.key, name: 'X' })).rejects.toMatchObject({
          code: 'forbidden',
        }),
      ),
    );
    const admin = await staffActor(db, 'platform_admin');
    await archiveProject(ctx, admin, { project: found.key });
    await expect(
      renameProject(ctx, admin, { project: found.key, name: 'X' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.archived' });
  });
});

describe('describing a project', () => {
  it('keeps links to the staff’s pages as their text only, since companies read it', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    await describeProject(ctx, admin, {
      project: found.key,
      description: `Ask [Ann](${ctx.baseUrl}/admin/users/1) about [the site](https://adiutor.dev).`,
    });
    expect((await storedProject(found.id)).description).toBe(
      'Ask Ann about [the site](https://adiutor.dev).',
    );
  });

  it('lets the lead edit what it is about while they work on it, and records only that it changed', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'client');
    const admin = await staffActor(db, 'platform_admin');
    await setProjectLead(ctx, admin, { project: found.key, lead: work.person.id });
    expect(
      await describeProject(ctx, work.person, { project: found.key, description: ' Our *site* ' }),
    ).toEqual({ changed: true });
    expect((await storedProject(found.id)).description).toBe('Our *site*');
    expect(await auditEvents(db, { action: 'project_changed' })).toEqual([
      expect.objectContaining({
        actorUserId: work.person.id,
        details: { project: found.key, description: true },
      }),
    ]);
    await db
      .update(projectCompany)
      .set({ level: 'follow' })
      .where(eq(projectCompany.projectId, found.id));
    await expect(
      describeProject(ctx, work.person, { project: found.key, description: 'Later' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('refuses someone who works on it without leading it, and an archived project', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    await expect(
      describeProject(ctx, support, { project: found.key, description: 'X' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    const manager = await staffActor(db, 'manager');
    expect(await describeProject(ctx, manager, { project: found.key, description: 'X' })).toEqual({
      changed: true,
    });
    await archiveProject(ctx, manager, { project: found.key });
    await expect(
      describeProject(ctx, manager, { project: found.key, description: 'Y' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.archived' });
  });
});

describe("choosing a project's lead", () => {
  it('takes a staff member or a company person who works on it, and records their names', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const admin = await staffActor(db, 'platform_admin');
    expect(await setProjectLead(ctx, admin, { project: found.key, lead: support.id })).toEqual({
      changed: true,
    });
    expect(await setProjectLead(ctx, admin, { project: found.key, lead: support.id })).toEqual({
      changed: false,
    });
    await setProjectLead(ctx, admin, { project: found.key, lead: work.person.id });
    await setProjectLead(ctx, admin, { project: found.key, lead: '' });
    expect((await storedProject(found.id)).leadId).toBeNull();
    expect(
      (await auditEvents(db, { action: 'project_lead_changed' })).map(
        ({ targetUserId, details }) => ({ targetUserId, details }),
      ),
    ).toEqual([
      {
        targetUserId: support.id,
        details: { project: found.key, from: { lead: null }, to: { lead: support.name } },
      },
      {
        targetUserId: work.person.id,
        details: {
          project: found.key,
          from: { lead: support.name },
          to: { lead: work.person.name },
        },
      },
      {
        targetUserId: null,
        details: { project: found.key, from: { lead: work.person.name }, to: { lead: null } },
      },
    ]);
  });

  it('refuses someone who does not work on it', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const finance = await staffMemberOf(found.id, 'finance');
    const outsider = await staffActor(db, 'support');
    const follow = await companyPersonOf(found.id, 'follow', 'admin');
    const watcher = await companyPersonOf(found.id, 'work', 'watcher');
    await Promise.all(
      [finance.id, outsider.id, follow.person.id, watcher.person.id, admin.id, 'nobody'].map(
        (lead) =>
          expect(setProjectLead(ctx, admin, { project: found.key, lead })).rejects.toMatchObject({
            code: 'invalid',
            key: 'errors.projects.leadDoesNotWork',
          }),
      ),
    );
    expect(await auditEvents(db, { action: 'project_lead_changed' })).toEqual([]);
  });

  it('is for the staff who manage projects only', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    await expect(
      setProjectLead(ctx, work.person, { project: found.key, lead: '' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('archiving and restoring a project', () => {
  it('archives and restores it once each, and records both', async () => {
    const found = await storeProject({ name: 'Website' });
    const manager = await staffActor(db, 'manager');
    expect(await archiveProject(ctx, manager, { project: found.key })).toEqual({
      changed: true,
      name: 'Website',
    });
    expect(await archiveProject(ctx, manager, { project: found.key })).toEqual({
      changed: false,
      name: 'Website',
    });
    expect(await storedProject(found.id)).toMatchObject({
      archivedAt: expect.any(Date),
      archivedBy: manager.id,
    });
    expect(await restoreProject(ctx, manager, { project: found.key })).toEqual({
      changed: true,
      name: 'Website',
    });
    expect(await storedProject(found.id)).toMatchObject({ archivedAt: null, archivedBy: null });
    expect(
      (await auditEvents(db, { actionLike: 'project_%' })).map(({ action, details }) => ({
        action,
        details,
      })),
    ).toEqual([
      { action: 'project_archived', details: { project: found.key, name: 'Website' } },
      { action: 'project_restored', details: { project: found.key, name: 'Website' } },
    ]);
  });

  it('refuses everyone else, and while signed in as someone', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const admin = await staffActor(db, 'platform_admin');
    await expect(archiveProject(ctx, support, { project: found.key })).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      archiveProject(ctx, signedInAs(admin, support), { project: found.key }),
    ).rejects.toMatchObject({ code: 'signed_in_as' });
  });
});

describe('while projects are off', () => {
  it('finds no project to change', async () => {
    const found = await storeProject();
    const support = await staffActor(db, 'support');
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const admin = await staffMemberOf(found.id, 'platform_admin');
    await saveSettings(db, { 'projects.enabled': false });
    const { key } = found;
    const changes: [string, () => Promise<unknown>][] = [
      ['rename', () => renameProject(ctx, admin, { project: key, name: 'X' })],
      ['describe', () => describeProject(ctx, admin, { project: key, description: 'X' })],
      ['lead', () => setProjectLead(ctx, admin, { project: key, lead: '' })],
      ['archive', () => archiveProject(ctx, admin, { project: key })],
      ['restore', () => restoreProject(ctx, admin, { project: key })],
      ['add member', () => addProjectMember(ctx, admin, { project: key, user: support.id })],
      ['remove member', () => removeProjectMember(ctx, admin, { project: key, user: admin.id })],
      [
        'give access',
        () =>
          giveCompanyAccess(ctx, admin, { project: key, company: work.companyId, level: 'work' }),
      ],
      [
        'change level',
        () =>
          changeCompanyLevel(ctx, admin, {
            project: key,
            company: work.companyId,
            level: 'follow',
          }),
      ],
      [
        'remove access',
        () => removeCompanyAccess(ctx, admin, { project: key, company: work.companyId }),
      ],
    ];
    const outcomes = await inSequence(changes, async ([name, run]) => {
      try {
        await run();
        return [name, 'done'];
      } catch (error) {
        return [name, error instanceof Error && 'code' in error ? error.code : error];
      }
    });
    expect(Object.fromEntries(outcomes)).toEqual(
      Object.fromEntries(changes.map(([name]) => [name, 'not_found'])),
    );
    expect(await auditEvents(db, { actionLike: 'project%' })).toEqual([]);
  });
});

describe('the projects switch', () => {
  it('turns projects off and on for a staff Admin, and records each change', async () => {
    const admin = await staffActor(db, 'platform_admin');
    expect(await getProjectsEnabled(ctx, admin)).toBe(true);
    expect(await setProjectsEnabled(ctx, admin, false)).toEqual({ changed: true });
    expect(await setProjectsEnabled(ctx, admin, false)).toEqual({ changed: false });
    expect(await getProjectsEnabled(ctx, admin)).toBe(false);
    expect(await auditEvents(db, { action: 'projects_settings_changed' })).toEqual([
      expect.objectContaining({
        actorUserId: admin.id,
        details: { from: { enabled: true }, to: { enabled: false } },
      }),
    ]);
    await expect(setProjectsEnabled(ctx, signedInAs(admin, admin), true)).rejects.toMatchObject({
      code: 'signed_in_as',
    });
  });
});
