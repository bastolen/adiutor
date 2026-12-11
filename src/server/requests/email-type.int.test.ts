/**
 * @file Integration tests for the type requests raised by email get
 * (decision 0075): the one a staff Admin chose, else the first that isn't
 * archived, and who may choose it. Which roles may is also in the
 * authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { requestType } from '@/db/schema';

import { createCompany, memberActor, staffActor } from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { readSettings } from '../settings';
import { emailRequestType, setEmailRequestType } from './email-type';
import { ctx, db } from './test-helpers';

/**
 * Archives a request type.
 *
 * @param key - The type's key.
 */
async function archive(key: string): Promise<void> {
  await db.update(requestType).set({ archivedAt: new Date() }).where(eq(requestType.key, key));
}

/**
 * Signs a staff member in as someone, as far as the services can tell.
 *
 * @param staff - The staff member.
 * @returns The staff member's actor with a sign-in as a user on it.
 */
function signedInAs(staff: Actor): Actor {
  return {
    ...staff,
    signedInAs: {
      staffId: staff.id,
      staffName: staff.name,
      endsAt: new Date(Date.now() + 30 * 60_000),
      returnTo: '/dashboard',
      staffPermissions: ['users:view', 'users:manage', 'audit:view'],
    },
  };
}

describe('emailRequestType', () => {
  it('is the first type that isn’t archived until one is chosen', async () => {
    expect(await emailRequestType(db)).toBe('hotfix');

    await archive('hotfix');
    expect(await emailRequestType(db)).toBe('bug');
  });

  it('is the chosen type, and the first active one again once that is archived', async () => {
    const admin = await staffActor(db, 'platform_admin');

    expect(await setEmailRequestType(ctx, admin, 'support')).toBe('support');
    expect(await emailRequestType(db)).toBe('support');

    await archive('support');
    expect(await emailRequestType(db)).toBe('hotfix');
  });
});

describe('setEmailRequestType', () => {
  it('saves the type for a staff Admin', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await setEmailRequestType(ctx, admin, 'new_feature');

    expect(await readSettings(db, ['requests.email_type'])).toEqual({
      'requests.email_type': 'new_feature',
    });
  });

  it('refuses a type that doesn’t exist or is archived, and keeps the one chosen', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await setEmailRequestType(ctx, admin, 'bug');
    await archive('support');

    await expect(setEmailRequestType(ctx, admin, 'nothing')).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.requestTypes.unavailable',
    });
    await expect(setEmailRequestType(ctx, admin, 'support')).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.requestTypes.unavailable',
    });
    expect(await emailRequestType(db)).toBe('bug');
  });

  it('refuses a staff Manager and someone at a company', async () => {
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const admin = await memberActor(db, company.id, 'admin');

    await expect(setEmailRequestType(ctx, manager, 'bug')).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(setEmailRequestType(ctx, admin, 'bug')).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('refuses while signed in as someone', async () => {
    const admin = signedInAs(await staffActor(db, 'platform_admin'));

    await expect(setEmailRequestType(ctx, admin, 'bug')).rejects.toMatchObject({
      code: 'signed_in_as',
    });
  });
});
