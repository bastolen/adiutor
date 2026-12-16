/**
 * @file Integration tests for whether someone gets the Projects section of
 * the navigation and its dashboard tile (`showsProjects`, decision 0088):
 * nobody while projects are off; the staff who manage projects always, so
 * they can create the first one; everyone else once they see a project
 * that isn't archived, as a staff member of it or through a company with
 * access, whatever its level.
 */
import { describe, expect, it } from 'vitest';

import { createCompany, memberActor, staffActor } from '../../../tests/integration/helpers';
import showsProjects from './navigation';
import {
  companyPersonOf,
  ctx,
  db,
  deactivateCompany,
  staffMemberOf,
  storeProject,
  turnOnProjects,
} from './test-helpers';

describe('showsProjects', () => {
  it('shows the section to nobody while projects are off', async () => {
    const stored = await storeProject();
    const admin = await staffActor(db, 'platform_admin');
    const member = await staffMemberOf(stored.id, 'support');
    const { person } = await companyPersonOf(stored.id, 'work', 'client');

    await expect(showsProjects(ctx, admin)).resolves.toBe(false);
    await expect(showsProjects(ctx, member)).resolves.toBe(false);
    await expect(showsProjects(ctx, person)).resolves.toBe(false);
  });

  it('shows it to the staff who manage projects before there is any', async () => {
    await turnOnProjects();

    await expect(showsProjects(ctx, await staffActor(db, 'platform_admin'))).resolves.toBe(true);
    await expect(showsProjects(ctx, await staffActor(db, 'manager'))).resolves.toBe(true);
  });

  it('shows it to other staff only once they are a member of a project', async () => {
    await turnOnProjects();
    const stored = await storeProject();
    await storeProject();

    await expect(showsProjects(ctx, await staffActor(db, 'support'))).resolves.toBe(false);
    await expect(showsProjects(ctx, await staffActor(db, 'finance'))).resolves.toBe(false);
    await expect(showsProjects(ctx, await staffMemberOf(stored.id, 'support'))).resolves.toBe(true);
    await expect(showsProjects(ctx, await staffMemberOf(stored.id, 'finance'))).resolves.toBe(true);
  });

  it('shows it to everyone at a company with access, whatever its level', async () => {
    await turnOnProjects();
    const stored = await storeProject();
    const works = await companyPersonOf(stored.id, 'work', 'client');
    const follows = await companyPersonOf(stored.id, 'follow', 'admin');
    const watcher = await memberActor(db, works.companyId, 'watcher');

    await expect(showsProjects(ctx, works.person)).resolves.toBe(true);
    await expect(showsProjects(ctx, follows.person)).resolves.toBe(true);
    await expect(showsProjects(ctx, watcher)).resolves.toBe(true);
  });

  it('hides it from someone at a company without access', async () => {
    await turnOnProjects();
    await storeProject();
    const other = await createCompany(db);

    await expect(showsProjects(ctx, await memberActor(db, other.id, 'admin'))).resolves.toBe(false);
  });

  it('hides it once the company with access is deactivated', async () => {
    await turnOnProjects();
    const stored = await storeProject();
    const { companyId, person } = await companyPersonOf(stored.id, 'work', 'client');
    await deactivateCompany(companyId);

    await expect(showsProjects(ctx, person)).resolves.toBe(false);
  });

  it('hides it when every project someone sees is archived', async () => {
    await turnOnProjects();
    const archived = await storeProject({ archivedAt: new Date() });
    const member = await staffMemberOf(archived.id, 'support');
    const { person } = await companyPersonOf(archived.id, 'work', 'client');

    await expect(showsProjects(ctx, member)).resolves.toBe(false);
    await expect(showsProjects(ctx, person)).resolves.toBe(false);
    await expect(showsProjects(ctx, await staffActor(db, 'platform_admin'))).resolves.toBe(true);
  });
});
