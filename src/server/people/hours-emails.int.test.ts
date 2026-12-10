/**
 * @file Integration tests for the user's own choice about the emails about
 * reserved hours (decision 0071): the staff who keep reserved hours choose
 * them about every company, off to begin with; the Admins of a company with
 * a bundle choose them about their company, on to begin with; nobody else,
 * and nobody while logging time is off. Each choice is saved for the user
 * only, in the column the emails read. That it's refused while a staff
 * member is signed in as them is in the authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { company, hoursBundle, user } from '@/db/schema';

import {
  addMember,
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
  storeBundle,
} from '../../../tests/integration/helpers';
import { ownHoursEmails, setOwnHoursEmails } from './hours-emails';

const { ctx, db } = setupTestContext();

beforeEach(async () => {
  await saveSettings(db, { 'hours.enabled': true });
});

/**
 * What a user's two switches hold.
 *
 * @param userId - The user.
 * @returns Their company and staff switches.
 */
async function switches(userId: string) {
  const [found] = await db
    .select({ company: user.hoursEmails, staff: user.staffHoursEmails })
    .from(user)
    .where(eq(user.id, userId));
  return found;
}

describe('the emails about reserved hours, in the user’s own account', () => {
  it('are off for the staff who keep reserved hours until they turn them on, for themselves only', async () => {
    const finance = await staffActor(db, 'finance');
    const manager = await staffActor(db, 'manager');

    expect(await ownHoursEmails(ctx, finance)).toEqual({ audience: 'staff', on: false });
    expect(await setOwnHoursEmails(ctx, finance, true)).toBe(true);
    expect(await ownHoursEmails(ctx, finance)).toEqual({ audience: 'staff', on: true });
    expect(await switches(finance.id)).toEqual({ company: true, staff: true });
    expect(await ownHoursEmails(ctx, manager)).toEqual({ audience: 'staff', on: false });

    await setOwnHoursEmails(ctx, finance, false);
    expect(await ownHoursEmails(ctx, finance)).toEqual({ audience: 'staff', on: false });
  });

  it('are on for the Admin of a company with a bundle until they turn them off', async () => {
    const tests = await createCompany(db);
    const admin = await memberActor(db, tests.id, 'admin');
    await storeBundle(db, tests.id);

    expect(await ownHoursEmails(ctx, admin)).toEqual({ audience: 'company', on: true });
    expect(await setOwnHoursEmails(ctx, admin, false)).toBe(false);
    expect(await ownHoursEmails(ctx, admin)).toEqual({ audience: 'company', on: false });
    expect(await switches(admin.id)).toEqual({ company: false, staff: false });
  });

  it('are chosen as staff by someone who keeps reserved hours and is a company’s Admin', async () => {
    const tests = await createCompany(db);
    await storeBundle(db, tests.id);
    const both = await staffActor(db, 'platform_admin');
    await addMember(db, tests.id, both.id, 'admin');

    expect(await ownHoursEmails(ctx, both)).toEqual({ audience: 'staff', on: false });
    await setOwnHoursEmails(ctx, both, true);
    expect(await switches(both.id)).toEqual({ company: true, staff: true });
  });

  it('aren’t a choice without a bundle, at a deactivated company, or for anyone else', async () => {
    const tests = await createCompany(db);
    const admin = await memberActor(db, tests.id, 'admin');
    const client = await memberActor(db, tests.id, 'client');
    const support = await staffActor(db, 'support');
    expect(await ownHoursEmails(ctx, admin)).toBeNull();

    // A removed bundle counts for nothing.
    const removed = await storeBundle(db, tests.id);
    await db.update(hoursBundle).set({ removedAt: new Date() }).where(eq(hoursBundle.id, removed));
    expect(await ownHoursEmails(ctx, admin)).toBeNull();

    await storeBundle(db, tests.id);
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, tests.id));
    expect(await ownHoursEmails(ctx, admin)).toBeNull();
    await expect(setOwnHoursEmails(ctx, admin, false)).rejects.toMatchObject({ code: 'forbidden' });

    expect(await ownHoursEmails(ctx, client)).toBeNull();
    expect(await ownHoursEmails(ctx, support)).toBeNull();
    await expect(setOwnHoursEmails(ctx, support, true)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('aren’t a choice while logging time is off', async () => {
    const finance = await staffActor(db, 'finance');
    await saveSettings(db, { 'hours.enabled': false });

    expect(await ownHoursEmails(ctx, finance)).toBeNull();
    await expect(setOwnHoursEmails(ctx, finance, true)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
