/**
 * @file Integration tests for whether someone gets the Requests section of
 * the menu and its dashboard tile (`showsRequests`, decision 0101): whoever
 * may raise a request somewhere always, a Watcher and Finance once there is a
 * request they may see, and someone in no active company never.
 */
import { describe, expect, it } from 'vitest';

import {
  actorFor,
  addMember,
  createCompany,
  createUser,
  memberActor,
  setupTestContext,
  staffActor,
  storeRequest,
} from '../../../tests/integration/helpers';
import showsRequests from './navigation';

const { ctx, db } = setupTestContext();

describe('showsRequests', () => {
  it.each(['platform_admin', 'manager', 'support'] as const)(
    'shows the section to a staff %s before there is a company or a request',
    async (role) => {
      expect(await showsRequests(ctx, await staffActor(db, role))).toBe(true);
    },
  );

  it.each(['admin', 'client'] as const)(
    'shows it to a company’s %s before there is a request',
    async (role) => {
      const company = await createCompany(db);
      expect(await showsRequests(ctx, await memberActor(db, company.id, role))).toBe(true);
    },
  );

  it('shows it to a Watcher once their own company has a request, a closed one too', async () => {
    const [own, other] = [await createCompany(db), await createCompany(db)];
    const watcher = await memberActor(db, own.id, 'watcher');
    await storeRequest(db, other.id);
    await storeRequest(db, null);
    expect(await showsRequests(ctx, watcher)).toBe(false);

    await storeRequest(db, own.id, { status: 'done' });
    expect(await showsRequests(ctx, watcher)).toBe(true);
  });

  it('shows it to Finance once there is any request, an internal one too', async () => {
    await createCompany(db);
    const finance = await staffActor(db, 'finance');
    expect(await showsRequests(ctx, finance)).toBe(false);

    await storeRequest(db, null);
    expect(await showsRequests(ctx, finance)).toBe(true);
  });

  it('shows it to Finance who may raise one as a Client themselves', async () => {
    const company = await createCompany(db);
    const finance = await staffActor(db, 'finance');
    await addMember(db, company.id, finance.id, 'client');

    expect(await showsRequests(ctx, await actorFor(db, finance.id))).toBe(true);
  });

  it('shows it to someone who only watches one company and may raise one in another', async () => {
    const [watched, own] = [await createCompany(db), await createCompany(db)];
    const userId = await createUser(db, 'multi@adiutor.test');
    await addMember(db, watched.id, userId, 'watcher');
    expect(await showsRequests(ctx, await actorFor(db, userId))).toBe(false);

    await addMember(db, own.id, userId, 'client');
    expect(await showsRequests(ctx, await actorFor(db, userId))).toBe(true);
  });

  it('hides it from someone in no company, or in deactivated ones only', async () => {
    const active = await createCompany(db);
    await storeRequest(db, active.id);
    const drifter = await actorFor(db, await createUser(db, 'drifter@adiutor.test'));
    expect(await showsRequests(ctx, drifter)).toBe(false);

    const closed = await createCompany(db, { deactivated: true });
    await storeRequest(db, closed.id);
    expect(await showsRequests(ctx, await memberActor(db, closed.id, 'admin'))).toBe(false);
    expect(await showsRequests(ctx, await memberActor(db, closed.id, 'watcher'))).toBe(false);
  });
});
