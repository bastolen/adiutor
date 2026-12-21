/**
 * @file Integration tests for who reads a project and what they may do there
 * (decision 0088), worked out from the stored rows whenever it's read: staff
 * Admins and Managers manage every project and work in one once they're a
 * member, other staff only see the ones they're members of (Support works,
 * Finance follows), everyone at a company with access gets its level (a
 * Watcher only reads, the higher level wins across two companies, a
 * deactivated company gives none), the lead edits, an archived project is
 * only read and managed, and nothing is found while projects are off. The
 * conditions that find who reads a project or works on it in a query agree
 * with those permissions, and the list of projects shows each reader exactly
 * the projects they may open.
 */
import { and, eq, inArray, type SQL } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { membership, project, user } from '@/db/schema';
import { getProjectPermissions, type ProjectPermission } from '@/lib/authz/projects';

import {
  actorFor,
  addMember,
  createCompany,
  inSequence,
  memberActor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import {
  getProjectAccess,
  inProjectSql,
  lockProjectForChange,
  projectReaderOf,
  worksOnProjectSql,
} from './access';
import { getProject, listProjects } from './read';
import {
  companyPersonOf,
  ctx,
  db,
  deactivateCompany,
  signedInAs,
  staffMemberOf,
  storeCompanyAccess,
  storeProject,
  turnOnProjects,
} from './test-helpers';

/** What the staff who manage projects may do in one they aren't a member of. */
const MANAGES: ProjectPermission[] = ['project:edit', 'project:manage', 'project:view'];
/** What someone who works on a project may do there. */
const WORKS: ProjectPermission[] = [
  'project:comment',
  'project:subscribe',
  'project:view',
  'project:work',
];
/** What someone who follows a project may do there. */
const FOLLOWS: ProjectPermission[] = ['project:comment', 'project:subscribe', 'project:view'];
/** What a Watcher may do there: read, and follow its tasks. */
const WATCHES: ProjectPermission[] = ['project:subscribe', 'project:view'];
/** What everyone in an archived project may do there. */
const READS: ProjectPermission[] = ['project:view'];

/**
 * What someone may do in a project, sorted, or `null` when it's not found for them.
 *
 * @param actor - Who reads it.
 * @param key - The project's key, as its address names it.
 * @returns The permissions, or `null`.
 */
async function permissionsOf(actor: Actor, key: string): Promise<ProjectPermission[] | null> {
  try {
    const access = await getProjectAccess(db, actor, key);
    return [...access.permissions].sort();
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'not_found') {
      return null;
    }
    throw error;
  }
}

/**
 * The keys of the projects someone's list shows, worked on or archived.
 *
 * @param actor - Who reads it.
 * @param archived - The archived ones instead.
 * @returns The keys, sorted.
 */
async function listedKeys(actor: Actor, archived = false): Promise<string[]> {
  const page = await listProjects(ctx, actor, { archived, size: 100 });
  return page.items.map(({ key }) => key).sort();
}

/** The kinds of lead the list and the project's page must agree on. */
const LEAD_KINDS = [
  'a working staff member',
  'a staff member who is not a member',
  'a Finance member',
  'a Watcher at a Work company',
  'an Admin at a Follow company',
  'a Client at a Work company',
  'a deactivated member',
] as const;

/**
 * Makes someone of a kind for a project's lead (without choosing them yet).
 *
 * @param kind - Which kind of lead.
 * @param projectId - The project.
 * @returns Their user ID.
 */
async function leadOfKind(kind: (typeof LEAD_KINDS)[number], projectId: string): Promise<string> {
  switch (kind) {
    case 'a working staff member':
      return (await staffMemberOf(projectId, 'support')).id;
    case 'a staff member who is not a member':
      return (await staffActor(db, 'support')).id;
    case 'a Finance member':
      return (await staffMemberOf(projectId, 'finance')).id;
    case 'a Watcher at a Work company':
      return (await companyPersonOf(projectId, 'work', 'watcher')).person.id;
    case 'an Admin at a Follow company':
      return (await companyPersonOf(projectId, 'follow', 'admin')).person.id;
    case 'a Client at a Work company':
      return (await companyPersonOf(projectId, 'work', 'client')).person.id;
    default: {
      const gone = await staffMemberOf(projectId, 'support');
      await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, gone.id));
      return gone.id;
    }
  }
}

beforeEach(async () => {
  await turnOnProjects();
});

describe('who reads a project', () => {
  it.each([
    // Only staff Admins delete for good what a project holds.
    { role: 'platform_admin', manages: ['project:delete', ...MANAGES] },
    { role: 'manager', manages: MANAGES },
  ] as const)(
    'gives a $role every project, and work once they are a member',
    async ({ role, manages }) => {
      const found = await storeProject();
      expect(await permissionsOf(await staffActor(db, role), found.key)).toEqual(manages);
      expect(await permissionsOf(await staffMemberOf(found.id, role), found.key)).toEqual(
        [...new Set([...manages, ...WORKS])].sort(),
      );
    },
  );

  it('shows other staff only the projects they are members of, Support working and Finance following', async () => {
    const found = await storeProject();
    expect(await permissionsOf(await staffActor(db, 'support'), found.key)).toBeNull();
    expect(await permissionsOf(await staffActor(db, 'finance'), found.key)).toBeNull();
    expect(await permissionsOf(await staffMemberOf(found.id, 'support'), found.key)).toEqual(WORKS);
    expect(await permissionsOf(await staffMemberOf(found.id, 'finance'), found.key)).toEqual(
      FOLLOWS,
    );
  });

  it('gives everyone at a company its level, and a Watcher only reading and following', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const follow = await companyPersonOf(found.id, 'follow', 'admin');
    expect(await permissionsOf(work.person, found.key)).toEqual(WORKS);
    expect(await permissionsOf(await memberActor(db, work.companyId, 'client'), found.key)).toEqual(
      WORKS,
    );
    expect(
      await permissionsOf(await memberActor(db, work.companyId, 'watcher'), found.key),
    ).toEqual(WATCHES);
    expect(await permissionsOf(follow.person, found.key)).toEqual(FOLLOWS);
    expect(
      await permissionsOf(await memberActor(db, follow.companyId, 'client'), found.key),
    ).toEqual(FOLLOWS);
    expect(
      await permissionsOf(await memberActor(db, follow.companyId, 'watcher'), found.key),
    ).toEqual(WATCHES);
  });

  it('hides a project from a company without access and from a deactivated one', async () => {
    const found = await storeProject();
    const other = await createCompany(db);
    expect(await permissionsOf(await memberActor(db, other.id, 'admin'), found.key)).toBeNull();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await deactivateCompany(work.companyId);
    expect(await permissionsOf(work.person, found.key)).toBeNull();
    expect(await listedKeys(work.person)).toEqual([]);
  });

  it('gives someone at two companies with access the higher level', async () => {
    const found = await storeProject();
    const follow = await companyPersonOf(found.id, 'follow', 'client');
    const work = await createCompany(db);
    await storeCompanyAccess(found.id, work.id, 'work');
    expect(await permissionsOf(follow.person, found.key)).toEqual(FOLLOWS);
    await addMember(db, work.id, follow.person.id, 'client');
    expect(await permissionsOf(await actorFor(db, follow.person.id), found.key)).toEqual(WORKS);
  });

  it('lets the lead edit only while they work on the project', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'client');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    expect(await permissionsOf(work.person, found.key)).toEqual(
      [...WORKS, 'project:edit' as const].sort(),
    );
    const follow = await companyPersonOf(found.id, 'follow', 'admin');
    await db.update(project).set({ leadId: follow.person.id }).where(eq(project.id, found.id));
    expect(await permissionsOf(follow.person, found.key)).toEqual(FOLLOWS);
  });

  it('only lets an archived project be read, and managed, and a staff Admin delete there', async () => {
    const found = await storeProject({ archivedAt: new Date() });
    const admin = await staffMemberOf(found.id, 'platform_admin');
    const support = await staffMemberOf(found.id, 'support');
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const manager = await staffMemberOf(found.id, 'manager');
    expect(await permissionsOf(admin, found.key)).toEqual([
      'project:delete',
      'project:manage',
      'project:view',
    ]);
    expect(await permissionsOf(manager, found.key)).toEqual(['project:manage', 'project:view']);
    expect(await permissionsOf(support, found.key)).toEqual(READS);
    expect(await permissionsOf(work.person, found.key)).toEqual(READS);
  });

  it('reads the same while a staff member is signed in as the user', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'client');
    const admin = await staffActor(db, 'platform_admin');
    expect(await permissionsOf(signedInAs(work.person, admin), found.key)).toEqual(WORKS);
  });

  it('finds a project by its key in any case, and nothing for what cannot be a key', async () => {
    const found = await storeProject({ key: 'WEB' });
    const admin = await staffActor(db, 'platform_admin');
    expect((await getProjectAccess(db, admin, ' web ')).project.id).toBe(found.id);
    await Promise.all(
      ['W', '1WEB', 'WEB-1', 'WEBSITE1234', 'APP'].map((key) =>
        expect(getProjectAccess(db, admin, key)).rejects.toMatchObject({ code: 'not_found' }),
      ),
    );
  });

  it('finds nothing while projects are off, for the staff who manage them too', async () => {
    const found = await storeProject();
    await saveSettings(db, { 'projects.enabled': false });
    const admin = await staffActor(db, 'platform_admin');
    await expect(getProjectAccess(db, admin, found.key)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(listProjects(ctx, admin)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('who reads a project or works on it, in a query', () => {
  /** The kinds of people the conditions must agree with the permissions on. */
  const KINDS = [
    'a staff Admin who is not a member',
    'a Manager who is not a member',
    'a Manager member',
    'a Support member',
    'a Finance member',
    'a Support who is not a member',
    'a member who left the staff',
    'a deactivated Support member',
    'a Client at a Work company',
    'an Admin at a Work company',
    'a Watcher at a Work company',
    'a Client at a Follow company',
    'a Watcher at a Follow and a Client at a Work company',
    'a Client at a deactivated Work company',
    'a Client at a company without access',
  ] as const;

  /**
   * Makes someone of a kind for a project.
   *
   * @param kind - Which kind of person.
   * @param projectId - The project.
   * @returns Their user ID.
   */
  async function personOfKind(kind: (typeof KINDS)[number], projectId: string): Promise<string> {
    switch (kind) {
      case 'a staff Admin who is not a member':
        return (await staffActor(db, 'platform_admin')).id;
      case 'a Manager who is not a member':
        return (await staffActor(db, 'manager')).id;
      case 'a Manager member':
        return (await staffMemberOf(projectId, 'manager')).id;
      case 'a Support member':
        return (await staffMemberOf(projectId, 'support')).id;
      case 'a Finance member':
        return (await staffMemberOf(projectId, 'finance')).id;
      case 'a Support who is not a member':
        return (await staffActor(db, 'support')).id;
      case 'a member who left the staff': {
        const left = await staffMemberOf(projectId, 'support');
        await db.update(user).set({ platformRole: null }).where(eq(user.id, left.id));
        return left.id;
      }
      case 'a deactivated Support member': {
        const gone = await staffMemberOf(projectId, 'support');
        await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, gone.id));
        return gone.id;
      }
      case 'a Client at a Work company':
        return (await companyPersonOf(projectId, 'work', 'client')).person.id;
      case 'an Admin at a Work company':
        return (await companyPersonOf(projectId, 'work', 'admin')).person.id;
      case 'a Watcher at a Work company':
        return (await companyPersonOf(projectId, 'work', 'watcher')).person.id;
      case 'a Client at a Follow company':
        return (await companyPersonOf(projectId, 'follow', 'client')).person.id;
      case 'a Watcher at a Follow and a Client at a Work company': {
        const both = await companyPersonOf(projectId, 'follow', 'watcher');
        const work = await createCompany(db);
        await storeCompanyAccess(projectId, work.id, 'work');
        await addMember(db, work.id, both.person.id, 'client');
        return both.person.id;
      }
      case 'a Client at a deactivated Work company': {
        const at = await companyPersonOf(projectId, 'work', 'client');
        await deactivateCompany(at.companyId);
        return at.person.id;
      }
      default:
        return (await memberActor(db, (await createCompany(db)).id, 'client')).id;
    }
  }

  /**
   * The IDs of the accounts a condition keeps, among some.
   *
   * @param condition - The condition on `user`.
   * @param among - The accounts.
   * @returns Their IDs.
   */
  async function kept(condition: SQL, among: readonly string[]): Promise<Set<string>> {
    const rows = await db
      .select({ id: user.id })
      .from(user)
      .where(and(condition, inArray(user.id, [...among])));
    return new Set(rows.map(({ id }) => id));
  }

  it('agrees with the permissions about every kind of person, archiving aside', async () => {
    const found = await storeProject({ archivedAt: new Date() });
    const ids = await inSequence(KINDS, (kind) => personOfKind(kind, found.id));
    const expected = await inSequence(ids, async (id) => {
      const [account] = await db
        .select({ platformRole: user.platformRole, deactivatedAt: user.deactivatedAt })
        .from(user)
        .where(eq(user.id, id));
      const own = await db
        .select({ companyId: membership.companyId, role: membership.role })
        .from(membership)
        .where(eq(membership.userId, id));
      const reader = await projectReaderOf(db, found, {
        id,
        platformRole: account?.platformRole ?? null,
        memberships: Object.fromEntries(own.map(({ companyId, role }) => [companyId, role])),
      });
      const permissions = getProjectPermissions(reader, { archived: false });
      const active = account?.deactivatedAt === null;
      return {
        works: active && permissions.has('project:work'),
        inProject: active && permissions.has('project:subscribe'),
        // Seeing it without being in it: the staff who manage every project.
        onlyReads:
          active && permissions.has('project:view') && !permissions.has('project:subscribe'),
      };
    });
    const works = await kept(worksOnProjectSql(user, found.id), ids);
    const inProject = await kept(inProjectSql(user, found.id), ids);

    ids.forEach((id, index) => {
      expect(
        {
          works: works.has(id),
          inProject: inProject.has(id),
          onlyReads: expected[index]?.onlyReads ?? false,
        },
        KINDS[index],
      ).toEqual(expected[index]);
    });
    // Every kind of answer comes up, so the comparison can't pass by keeping nobody.
    expect(works.size).toBeGreaterThan(0);
    expect(inProject.size).toBeGreaterThan(works.size);
    expect(expected.some(({ onlyReads }) => onlyReads)).toBe(true);
  });
});

describe('checking again inside a change', () => {
  /**
   * Locks a project for a change as a service does, inside a transaction of its own.
   *
   * @param actor - Who changes it.
   * @param projectId - The project.
   * @param permission - What the change needs.
   * @param throughCompanies - Whether their company access counts.
   * @returns What the lock found.
   */
  const lockFor = (
    actor: Actor,
    projectId: string,
    permission: ProjectPermission,
    throughCompanies = false,
  ) =>
    db.transaction((tx) =>
      lockProjectForChange(tx, actor, projectId, permission, { throughCompanies }),
    );

  it('refuses someone deactivated or no longer managing projects since the page loaded', async () => {
    const found = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const manager = await staffActor(db, 'manager');
    await getProjectAccess(db, admin, found.key);
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, admin.id));
    await expect(lockFor(admin, found.id, 'project:manage')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await db.update(user).set({ platformRole: 'support' }).where(eq(user.id, manager.id));
    await expect(lockFor(manager, found.id, 'project:manage')).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it("goes by the company's access as it is now", async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    expect(
      (await lockFor(work.person, found.id, 'project:edit', true)).permissions.has('project:edit'),
    ).toBe(true);
    await deactivateCompany(work.companyId);
    await expect(lockFor(work.person, found.id, 'project:edit', true)).rejects.toMatchObject({
      code: 'forbidden',
    });
    // Without its company access counting, a company person may do nothing.
    const other = await companyPersonOf(found.id, 'work', 'admin');
    await expect(lockFor(other.person, found.id, 'project:view')).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('refuses work once the project is archived, and everything once projects are off', async () => {
    const found = await storeProject();
    const support = await staffMemberOf(found.id, 'support');
    const admin = await staffActor(db, 'platform_admin');
    await db.update(project).set({ archivedAt: new Date() }).where(eq(project.id, found.id));
    await expect(lockFor(support, found.id, 'project:work')).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.projects.archived',
    });
    expect((await lockFor(admin, found.id, 'project:manage')).project.id).toBe(found.id);
    await saveSettings(db, { 'projects.enabled': false });
    await expect(lockFor(admin, found.id, 'project:manage')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('the list of projects', () => {
  it('shows each reader exactly the projects they may open', async () => {
    const [first, second, third] = [
      await storeProject(),
      await storeProject(),
      await storeProject(),
    ];
    const support = await staffMemberOf(first.id, 'support');
    const work = await companyPersonOf(second.id, 'work', 'watcher');
    const finance = await staffActor(db, 'finance');
    const manager = await staffActor(db, 'manager');
    expect(await listedKeys(support)).toEqual([first.key]);
    expect(await listedKeys(work.person)).toEqual([second.key]);
    expect(await listedKeys(finance)).toEqual([]);
    expect(await listedKeys(manager)).toEqual([first.key, second.key, third.key].sort());
    const pairs = [support, work.person, finance, manager].flatMap((reader) =>
      [first, second, third].map((each) => ({ reader, key: each.key })),
    );
    await Promise.all(
      pairs.map(async ({ reader, key }) => {
        expect((await listedKeys(reader)).includes(key)).toBe(
          (await permissionsOf(reader, key)) !== null,
        );
      }),
    );
  });

  it('lists the archived projects apart', async () => {
    const open = await storeProject();
    const archived = await storeProject({ archivedAt: new Date() });
    const admin = await staffActor(db, 'platform_admin');
    expect(await listedKeys(admin)).toEqual([open.key]);
    expect(await listedKeys(admin, true)).toEqual([archived.key]);
  });

  it('searches the name and the key, and sorts by name or by when it was created', async () => {
    const beta = await storeProject({ key: 'BETA', name: 'adiutor tests beta' });
    const alpha = await storeProject({ key: 'ALPHA', name: 'Adiutor Tests Alpha' });
    const admin = await staffActor(db, 'platform_admin');
    /**
     * The keys the list shows the Admin.
     *
     * @param options - The list's options.
     * @returns The keys, in the list's order.
     */
    const keys = async (options: Parameters<typeof listProjects>[2]) =>
      (await listProjects(ctx, admin, options)).items.map(({ key }) => key);
    expect(await keys({})).toEqual([alpha.key, beta.key]);
    expect(await keys({ sort: 'created', dir: 'desc' })).toEqual([alpha.key, beta.key]);
    expect(await keys({ sort: 'created', dir: 'asc' })).toEqual([beta.key, alpha.key]);
    expect(await keys({ search: 'ALPH' })).toEqual([alpha.key]);
    expect(await keys({ search: 'tests beta' })).toEqual([beta.key]);
    expect(await keys({ search: '%' })).toEqual([]);
  });

  it("names the lead exactly when the project's page counts them", async () => {
    const manager = await staffActor(db, 'manager');
    const keys = await inSequence(LEAD_KINDS, async (kind) => {
      const found = await storeProject();
      const leadId = await leadOfKind(kind, found.id);
      await db.update(project).set({ leadId }).where(eq(project.id, found.id));
      return found.key;
    });
    const listed = new Map(
      (await listProjects(ctx, manager, { size: 100 })).items.map(({ key, lead }) => [key, lead]),
    );
    const shown = await inSequence(keys, async (key) => {
      const { lead } = await getProject(ctx, manager, key);
      return { inList: listed.get(key), onPage: lead?.counts ? lead.name : null };
    });
    shown.forEach(({ inList, onPage }, index) => {
      expect(inList, LEAD_KINDS[index]).toBe(onPage);
    });
    expect(shown.filter(({ inList }) => inList !== null)).toHaveLength(2);
  });

  it('names the lead only while they count, and counts only active companies', async () => {
    const found = await storeProject();
    const work = await companyPersonOf(found.id, 'work', 'admin');
    const other = await companyPersonOf(found.id, 'follow', 'admin');
    await db.update(project).set({ leadId: work.person.id }).where(eq(project.id, found.id));
    const admin = await staffActor(db, 'platform_admin');
    /**
     * The one project in the Admin's list.
     *
     * @returns It.
     */
    const item = async () => (await listProjects(ctx, admin)).items[0];
    expect(await item()).toMatchObject({ lead: work.person.name, companies: 2, archived: false });
    await deactivateCompany(other.companyId);
    expect(await item()).toMatchObject({ lead: work.person.name, companies: 1 });
    await deactivateCompany(work.companyId);
    expect(await item()).toMatchObject({ lead: null, companies: 0 });
  });
});
