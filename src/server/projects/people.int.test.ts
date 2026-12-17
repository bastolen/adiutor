/**
 * @file Integration tests for who's in a project (decision 0088): staff
 * Admins and Managers add and remove its staff members (only active staff)
 * and give companies access with a level, change it and take it away (only
 * active companies), each change in the audit log and the reader's access
 * following at once; an archived project refuses them; the pickers list who
 * can still be brought in and who may lead; and the project's page names
 * everyone in it to its readers, with IDs only for the staff, deactivated
 * companies only for the staff and a lead who no longer counts only for
 * those who manage it.
 */
import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { project, user } from '@/db/schema';

import {
  addMember,
  auditEvents,
  createCompany,
  createUser,
  memberActor,
  staffActor,
} from '../../../tests/integration/helpers';
import { removeFromStaff } from '../people/staff';
import { getProjectAccess } from './access';
import {
  addProjectMember,
  changeCompanyLevel,
  giveCompanyAccess,
  listProjectChoices,
  removeCompanyAccess,
  removeProjectMember,
} from './people';
import { getProject, listLeadChoices } from './read';
import {
  companyPersonOf,
  ctx,
  db,
  deactivateCompany,
  signedInAs,
  staffMemberOf,
  storeProject,
  storeProjectMember,
  turnOnProjects,
} from './test-helpers';

/**
 * Deactivates someone's account directly.
 *
 * @param userId - The person.
 */
async function deactivateUser(userId: string): Promise<void> {
  await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, userId));
}

beforeEach(async () => {
  await turnOnProjects();
});

describe("a project's staff members", () => {
  it('adds and removes someone on the staff, who sees the project only meanwhile', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const input = { project: found.key, user: support.id };
    expect(await addProjectMember(ctx, manager, input)).toEqual({ changed: true });
    expect(await addProjectMember(ctx, manager, input)).toEqual({ changed: false });
    expect((await getProjectAccess(db, support, found.key)).permissions.has('project:work')).toBe(
      true,
    );
    expect(await removeProjectMember(ctx, manager, input)).toEqual({ changed: true });
    expect(await removeProjectMember(ctx, manager, input)).toEqual({ changed: false });
    await expect(getProjectAccess(db, support, found.key)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await auditEvents(db, { actionLike: 'project_member_%' })).toEqual([
      {
        action: 'project_member_added',
        actorUserId: manager.id,
        targetUserId: support.id,
        companyId: null,
        details: { project: found.key, name: support.name },
      },
      {
        action: 'project_member_removed',
        actorUserId: manager.id,
        targetUserId: support.id,
        companyId: null,
        details: { project: found.key, name: support.name },
      },
    ]);
  });

  it('keeps a lead who is removed, who counts again once they are back', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const admin = await staffActor(db, 'platform_admin');
    await db.update(project).set({ leadId: support.id }).where(eq(project.id, found.id));
    const input = { project: found.key, user: support.id };
    await removeProjectMember(ctx, admin, input);
    expect((await getProject(ctx, admin, found.key)).lead).toMatchObject({ counts: false });
    await addProjectMember(ctx, admin, input);
    expect((await getProject(ctx, admin, found.key)).lead).toMatchObject({ counts: true });
  });

  it('ends the memberships of someone taken off the staff, so coming back gives them none', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const admin = await staffActor(db, 'platform_admin');
    await removeFromStaff(ctx, admin, support.id);
    await db.update(user).set({ platformRole: 'support' }).where(eq(user.id, support.id));
    await expect(getProjectAccess(db, support, found.key)).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('lets a staff Admin or Manager who is not a member add themself, until archived', async () => {
    const found = await storeProject();
    const manager = await staffActor(db, 'manager');
    expect((await getProject(ctx, manager, found.key)).mayAddSelf).toBe(true);
    await addProjectMember(ctx, manager, { project: found.key, user: manager.id });
    expect((await getProject(ctx, manager, found.key)).mayAddSelf).toBe(false);
    const admin = await staffActor(db, 'platform_admin');
    await db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, found.id));
    expect((await getProject(ctx, admin, found.key)).mayAddSelf).toBe(false);
  });

  it('refuses someone who is not active staff', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const deactivated = await staffActor(db, 'support');
    await deactivateUser(deactivated.id);
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await Promise.all(
      [deactivated.id, work.person.id, randomUUID()].map((userId) =>
        expect(
          addProjectMember(ctx, admin, { project: found.key, user: userId }),
        ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.notStaff' }),
      ),
    );
    await expect(
      addProjectMember(ctx, admin, { project: found.key, user: 'nobody' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is for the staff who manage projects only, and not while archived or signed in as someone', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const finance = await staffActor(db, 'finance');
    const admin = await staffActor(db, 'platform_admin');
    const input = { project: found.key, user: finance.id };
    await expect(addProjectMember(ctx, support, input)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(addProjectMember(ctx, signedInAs(admin, support), input)).rejects.toMatchObject({
      code: 'signed_in_as',
    });
    await db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, found.id));
    await expect(addProjectMember(ctx, admin, input)).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.projects.archived',
    });
    await expect(
      removeProjectMember(ctx, admin, { project: found.key, user: support.id }),
    ).rejects.toMatchObject({ key: 'errors.projects.archived' });
  });
});

describe('company access', () => {
  it('gives a company access, changes its level and takes it away, its people following at once', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const other = await createCompany(db, { name: 'Adiutor Tests Beta' });
    const client = await memberActor(db, other.id, 'client');
    const input = { project: found.key, company: other.id };
    expect(await giveCompanyAccess(ctx, admin, { ...input, level: 'follow' })).toEqual({
      name: 'Adiutor Tests Beta',
    });
    expect((await getProjectAccess(db, client, found.key)).permissions.has('project:work')).toBe(
      false,
    );
    expect(await changeCompanyLevel(ctx, admin, { ...input, level: 'work' })).toEqual({
      changed: true,
    });
    expect(await changeCompanyLevel(ctx, admin, { ...input, level: 'work' })).toEqual({
      changed: false,
    });
    expect((await getProjectAccess(db, client, found.key)).permissions.has('project:work')).toBe(
      true,
    );
    expect(await removeCompanyAccess(ctx, admin, input)).toEqual({
      changed: true,
      name: 'Adiutor Tests Beta',
    });
    expect(await removeCompanyAccess(ctx, admin, input)).toEqual({
      changed: false,
      name: 'Adiutor Tests Beta',
    });
    await expect(getProjectAccess(db, client, found.key)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(
      (await auditEvents(db, { actionLike: 'project_company_%' })).map(
        ({ action, companyId, details }) => ({ action, companyId, details }),
      ),
    ).toEqual([
      {
        action: 'project_company_added',
        companyId: other.id,
        details: { project: found.key, company: 'Adiutor Tests Beta', level: 'follow' },
      },
      {
        action: 'project_company_changed',
        companyId: other.id,
        details: {
          project: found.key,
          company: 'Adiutor Tests Beta',
          from: { level: 'follow' },
          to: { level: 'work' },
        },
      },
      {
        action: 'project_company_removed',
        companyId: other.id,
        details: { project: found.key, company: 'Adiutor Tests Beta' },
      },
    ]);
  });

  it('refuses a company with access already, a deactivated or unknown one and a level that is not one', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await expect(
      giveCompanyAccess(ctx, admin, { project: found.key, company: work.companyId, level: 'work' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.hasAccess' });
    const deactivated = await createCompany(db, { deactivated: true });
    await expect(
      giveCompanyAccess(ctx, admin, { project: found.key, company: deactivated.id, level: 'work' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.companyDeactivated' });
    await expect(
      giveCompanyAccess(ctx, admin, { project: found.key, company: randomUUID(), level: 'work' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    const other = await createCompany(db);
    await expect(
      giveCompanyAccess(ctx, admin, { project: found.key, company: other.id, level: 'manage' }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      changeCompanyLevel(ctx, admin, { project: found.key, company: other.id, level: 'work' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.projects.noAccess' });
  });

  it('is for the staff who manage projects only', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const other = await createCompany(db);
    await expect(
      giveCompanyAccess(ctx, work.person, { project: found.key, company: other.id, level: 'work' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      removeCompanyAccess(ctx, work.person, { project: found.key, company: work.companyId }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('the pickers', () => {
  it('lists the active staff and companies not in the project yet, for those who manage it', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin', 'zoe@adiutor.test');
    const member = await staffMemberOf(found.id, 'support');
    const outsider = await staffActor(db, 'finance', 'amy@adiutor.test');
    await deactivateUser((await staffActor(db, 'support')).id);
    await createUser(db, 'person@adiutor.test');
    const inside = await companyPersonOf(found.id, 'follow', 'admin');
    const outside = await createCompany(db, { name: 'Adiutor Tests Outside' });
    await createCompany(db, { name: 'Adiutor Tests Gone', deactivated: true });
    const choices = await listProjectChoices(ctx, admin, found.key);
    expect(choices.members.map(({ id }) => id)).toEqual([outsider.id, admin.id]);
    expect(choices.companies).toEqual([{ id: outside.id, name: 'Adiutor Tests Outside' }]);
    expect(choices.members.some(({ id }) => id === member.id)).toBe(false);
    await expect(listProjectChoices(ctx, member, found.key)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(listProjectChoices(ctx, inside.person, found.key)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('lists who may lead: working staff members and Admins and Clients at Work companies, once each', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const support = await staffMemberOf(found.id, 'support');
    await staffMemberOf(found.id, 'finance');
    const work = await companyPersonOf(found.id, 'work', 'client');
    await addMember(db, work.companyId, (await staffActor(db, 'support')).id, 'watcher');
    await companyPersonOf(found.id, 'follow', 'admin');
    const second = await companyPersonOf(found.id, 'work', 'admin');
    await addMember(db, second.companyId, work.person.id, 'admin');
    const choices = await listLeadChoices(ctx, admin, found.key);
    expect(choices.map(({ id }) => id).sort()).toEqual(
      [support.id, work.person.id, second.person.id].sort(),
    );
    expect(choices.find(({ id }) => id === support.id)?.company).toBeNull();
    await expect(listLeadChoices(ctx, support, found.key)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});

describe("a project's page", () => {
  it('marks a lead who is one of the staff members, for every reader', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const follow = await companyPersonOf(found.id, 'follow', 'client');
    await db.update(project).set({ leadId: support.id }).where(eq(project.id, found.id));
    expect((await getProject(ctx, follow.person, found.key)).lead).toEqual({
      id: null,
      name: support.name,
      staff: true,
      counts: true,
    });
  });

  it('names everyone in it to its readers, with IDs only for the staff', async () => {
    const found = await storeProject({ description: 'About' });
    const support = await staffMemberOf(found.id, 'support');
    const gone = await staffMemberOf(found.id, 'finance');
    await deactivateUser(gone.id);
    const work = await companyPersonOf(found.id, 'work', 'client');
    const follow = await companyPersonOf(found.id, 'follow', 'watcher');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));

    const forCompany = await getProject(ctx, follow.person, found.key.toLowerCase());
    expect(forCompany).toMatchObject({
      key: found.key,
      description: 'About',
      archived: false,
      lead: { id: null, name: work.person.name, staff: false, counts: true },
      members: [{ id: null, name: support.name, role: null }],
      permissions: ['project:view', 'project:subscribe'],
      mayAddSelf: false,
    });
    expect(forCompany.companies).toHaveLength(2);
    expect(forCompany.companies.map(({ id, level }) => ({ id, level }))).toEqual(
      expect.arrayContaining([
        { id: null, level: 'work' },
        { id: null, level: 'follow' },
      ]),
    );

    const forStaff = await getProject(ctx, support, found.key);
    expect(forStaff.lead).toEqual({
      id: work.person.id,
      name: work.person.name,
      staff: false,
      counts: true,
    });
    expect(forStaff.members).toEqual([{ id: support.id, name: support.name, role: 'support' }]);
    expect(forStaff.companies.map(({ id }) => id).sort()).toEqual(
      [work.companyId, follow.companyId].sort(),
    );
  });

  it('shows deactivated companies and a lead who no longer counts only to the staff', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const follow = await companyPersonOf(found.id, 'follow', 'client');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    await deactivateCompany(work.companyId);
    const manager = await staffActor(db, 'manager');
    const forManager = await getProject(ctx, manager, found.key);
    expect(forManager.lead).toEqual({
      id: work.person.id,
      name: work.person.name,
      staff: false,
      counts: false,
    });
    expect(forManager.companies.find(({ id }) => id === work.companyId)).toMatchObject({
      deactivated: true,
    });
    const forCompany = await getProject(ctx, follow.person, found.key);
    expect(forCompany.lead).toBeNull();
    expect(forCompany.companies).toEqual([
      expect.objectContaining({ level: 'follow', deactivated: false }),
    ]);
    const support = await staffActor(db, 'support');
    await storeProjectMember(found.id, support.id);
    expect((await getProject(ctx, support, found.key)).lead).toBeNull();
  });
});
