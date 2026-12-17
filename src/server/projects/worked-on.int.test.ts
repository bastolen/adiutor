/**
 * @file Integration tests for the projects someone has, as a list outside
 * the projects module reads them (My tasks, decision 0088): the projects
 * they work on now, with each one's key and name (a staff member whose role
 * works, an Admin or Client at a company with Work access; never someone
 * who follows or only reads, an archived project, a deactivated company or
 * account), whether they work on any, and whether a key names a project
 * they see.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { membership, projectMember, user } from '@/db/schema';

import { createCompany, memberActor, staffActor } from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import {
  companyPersonOf,
  db,
  deactivateCompany,
  staffMemberOf,
  storeCompanyAccess,
  storeProject,
} from './test-helpers';
import { projectsWorkedOnBy, seesProjectWithKey, worksOnAnyProject } from './worked-on';

/**
 * The projects someone works on, as a list joins them: key and name, by key.
 *
 * @param actor - Who.
 * @returns Their projects.
 */
async function workedOnBy(actor: Actor): Promise<{ key: string; name: string }[]> {
  const workedOn = projectsWorkedOnBy(db, actor);
  return db.select({ key: workedOn.key, name: workedOn.name }).from(workedOn).orderBy(workedOn.key);
}

describe('projectsWorkedOnBy and worksOnAnyProject', () => {
  it('give the projects someone works on now, with each one’s key and name', async () => {
    const first = await storeProject({ name: 'Website' });
    const second = await storeProject({ name: 'Apps' });
    const { companyId, person: client } = await companyPersonOf(first.id, 'work', 'client');
    await storeCompanyAccess(second.id, companyId, 'work');
    const staff = await staffMemberOf(first.id, 'support');
    const admin = await memberActor(db, companyId, 'admin');

    const both = [first, second]
      .map(({ key, name }) => ({ key, name }))
      .sort((a, b) => a.key.localeCompare(b.key));
    expect(await workedOnBy(client)).toEqual(both);
    expect(await workedOnBy(admin)).toEqual(both);
    expect(await workedOnBy(staff)).toEqual([{ key: first.key, name: 'Website' }]);
    expect(await worksOnAnyProject(db, client)).toBe(true);
    expect(await worksOnAnyProject(db, staff)).toBe(true);
  });

  it('give none to someone who only follows or reads a project', async () => {
    const stored = await storeProject();
    const follower = (await companyPersonOf(stored.id, 'follow', 'client')).person;
    const { companyId } = await companyPersonOf(stored.id, 'work', 'client');
    const watcher = await memberActor(db, companyId, 'watcher');
    const finance = await staffMemberOf(stored.id, 'finance');
    // The staff who manage every project read it without being in it.
    const manager = await staffActor(db, 'manager');
    const outsider = await staffActor(db, 'support');

    const readers = [follower, watcher, finance, manager, outsider];
    expect(await Promise.all(readers.map(workedOnBy))).toEqual(readers.map(() => []));
    expect(await Promise.all(readers.map((reader) => worksOnAnyProject(db, reader)))).toEqual(
      readers.map(() => false),
    );
  });

  it('leave out an archived project, a deactivated company, a deactivated account and a member taken off', async () => {
    const archived = await storeProject({ archivedAt: new Date() });
    const archivedWorker = (await companyPersonOf(archived.id, 'work', 'client')).person;
    const stored = await storeProject();
    const { companyId, person: client } = await companyPersonOf(stored.id, 'work', 'client');
    const colleague = await memberActor(db, companyId, 'client');
    const staff = await staffMemberOf(stored.id, 'support');
    expect(await workedOnBy(colleague)).toHaveLength(1);

    await deactivateCompany(companyId);
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, staff.id));

    expect(await workedOnBy(archivedWorker)).toEqual([]);
    expect(await workedOnBy(client)).toEqual([]);
    expect(await workedOnBy(staff)).toEqual([]);

    // Read as the rows are now: a staff member taken off the project no longer works on it.
    const other = await staffMemberOf(stored.id, 'manager');
    expect(await worksOnAnyProject(db, other)).toBe(true);
    await db.delete(projectMember).where(eq(projectMember.userId, other.id));
    expect(await worksOnAnyProject(db, other)).toBe(false);
  });

  it('give a project once to someone who works on it through two companies', async () => {
    const stored = await storeProject();
    const { person } = await companyPersonOf(stored.id, 'work', 'admin');
    const other = await createCompany(db);
    await storeCompanyAccess(stored.id, other.id, 'work');
    await db.insert(membership).values({ companyId: other.id, userId: person.id, role: 'client' });

    expect(await workedOnBy(person)).toEqual([{ key: stored.key, name: stored.name }]);
  });
});

describe('seesProjectWithKey', () => {
  it('names a project someone sees, archived too, and none they don’t', async () => {
    const stored = await storeProject();
    const archived = await storeProject({ archivedAt: new Date() });
    const hidden = await storeProject();
    const follower = (await companyPersonOf(stored.id, 'follow', 'client')).person;
    const finance = await staffMemberOf(archived.id, 'finance');
    const manager = await staffActor(db, 'manager');

    expect(await seesProjectWithKey(db, follower, stored.key)).toBe(true);
    expect(await seesProjectWithKey(db, follower, hidden.key)).toBe(false);
    expect(await seesProjectWithKey(db, finance, archived.key)).toBe(true);
    expect(await seesProjectWithKey(db, finance, stored.key)).toBe(false);
    // The staff who manage every project see every key.
    expect(await seesProjectWithKey(db, manager, hidden.key)).toBe(true);
    expect(await seesProjectWithKey(db, manager, 'NOPE')).toBe(false);
  });
});
