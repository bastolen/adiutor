/**
 * @file Integration tests for deleting a company for good (decision 0104):
 * planning it only for a deactivated company, once, 14 days ahead, by its
 * name typed and with a recent confirmation; the other staff Admins are
 * emailed and nobody else; reactivating is refused until it's cancelled;
 * and once the job has started it the company and its requests are gone
 * for everyone. What the job then deletes is tested with the job
 * (`planned-company-deletions.int.test.ts`). Which roles may do it is in the
 * authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { company, plannedDeletion, requestLink, user } from '@/db/schema';

import {
  actorFor,
  addMember,
  atTheSameMoment,
  auditEvents,
  createCompany,
  createStaffSettings,
  createUser,
  enableTwoFactor,
  memberActor,
  minutesAgo,
  setupTestContext,
  staffActor,
  storeRequest,
} from '../../../tests/integration/helpers';
import { getCompanyAccess } from '../access';
import { getRequest, listRequests } from '../requests';
import { listCompanies, setCompanyActive } from './companies';
import {
  cancelCompanyDeletion,
  countAccountsOnlyAt,
  planCompanyDeletion,
  readCompanyDeletion,
  startCompanyDeletion,
} from './company-deletion';
import companyDeletionPlannedEmailFor from './company-deletion-notice';

const { ctx, db } = setupTestContext();

/** A day, in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/** What's written everywhere in the company that's deleted, to look for afterwards. */
const SECRET = 'swordfish';

/**
 * A deactivated company, and a staff Admin.
 *
 * @returns Both.
 */
async function deactivatedCompany() {
  await createStaffSettings(db);
  const stored = await createCompany(db, { name: `Adiutor Tests ${SECRET}`, deactivated: true });
  return { ...stored, admin: await staffActor(db, 'platform_admin') };
}

/**
 * Moves a company's plan into the past.
 *
 * @param companyId - The company.
 */
async function makeDue(companyId: string): Promise<void> {
  await db
    .update(plannedDeletion)
    .set({ dueAt: minutesAgo(1) })
    .where(eq(plannedDeletion.companyId, companyId));
}

describe('planCompanyDeletion', () => {
  it('plans it 14 days ahead, by its name in any case, and names it in the audit log', async () => {
    const { id, name, admin } = await deactivatedCompany();
    const before = Date.now();
    const planned = await planCompanyDeletion(ctx, admin, {
      company: id,
      confirmName: ` ${name.toUpperCase()} `,
      deleteAccounts: true,
    });
    expect(planned.name).toBe(name);
    expect(Math.abs(planned.dueAt.getTime() - (before + 14 * DAY))).toBeLessThan(DAY / 12);
    expect(await readCompanyDeletion(ctx, admin, id)).toEqual({
      dueAt: planned.dueAt,
      deleteAccounts: true,
    });
    expect(await auditEvents(db, { action: 'company_deletion_planned' })).toEqual([
      expect.objectContaining({
        actorUserId: admin.id,
        details: { name, deleteAccounts: true },
      }),
    ]);
  });

  it('refuses an active company, another name, and planning it twice', async () => {
    const { id, name, admin } = await deactivatedCompany();
    const active = await createCompany(db);
    await expect(
      planCompanyDeletion(ctx, admin, {
        company: active.id,
        confirmName: active.name,
        deleteAccounts: false,
      }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.deletion.deactivateFirst' });
    for (const confirmName of ['', 'Adiutor Tests', active.name, 'x'.repeat(600)]) {
      // eslint-disable-next-line no-await-in-loop -- one after the other
      await expect(
        planCompanyDeletion(ctx, admin, { company: id, confirmName, deleteAccounts: false }),
      ).rejects.toMatchObject({ code: 'invalid', key: 'errors.deletion.wrongName' });
    }
    const input = { company: id, confirmName: name, deleteAccounts: false };
    await planCompanyDeletion(ctx, admin, input);
    await expect(planCompanyDeletion(ctx, admin, input)).rejects.toMatchObject({
      code: 'conflict',
      key: 'errors.deletion.companyAlreadyPlanned',
    });
  });

  it('asks for a confirmation from the last 15 minutes, which cancelling doesn’t', async () => {
    const { id, name } = await deactivatedCompany();
    const adminId = await createUser(db, 'late-admin@adiutor.test');
    await db.update(user).set({ platformRole: 'platform_admin' }).where(eq(user.id, adminId));
    await enableTwoFactor(db, adminId);
    const late = await actorFor(db, adminId, { confirmedAt: minutesAgo(16) });
    const input = { company: id, confirmName: name, deleteAccounts: false };
    await expect(planCompanyDeletion(ctx, late, input)).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    await planCompanyDeletion(
      ctx,
      await actorFor(db, adminId, { confirmedAt: minutesAgo(1) }),
      input,
    );
    expect(await cancelCompanyDeletion(ctx, late, { company: id })).toEqual({ changed: true });
    expect(await cancelCompanyDeletion(ctx, late, { company: id })).toEqual({ changed: false });
    expect(await auditEvents(db, { action: 'company_deletion_cancelled' })).toHaveLength(1);
  });

  it('emails the other active staff Admins, unless it was cancelled meanwhile', async () => {
    const { id, name, slug, admin } = await deactivatedCompany();
    const other = await staffActor(db, 'platform_admin');
    await staffActor(db, 'manager');
    await planCompanyDeletion(ctx, admin, {
      company: id,
      confirmName: name,
      deleteAccounts: false,
    });
    const queued = await db.query.queuedJob.findMany();
    const payloads = queued
      .filter(({ kind }) => kind === 'deletion-planned')
      .map(({ payload }) => payload as { recipientId: string; deletionId: string });
    expect(payloads.map(({ recipientId }) => recipientId)).toEqual([other.id]);
    const [payload] = payloads;
    if (!payload) {
      throw new Error('No email was queued.');
    }
    const email = await companyDeletionPlannedEmailFor(ctx, payload);
    expect(email?.subject).toBe(`${name} is going to be deleted for good`);
    expect(email?.text).toContain(`${ctx.baseUrl}/companies/${slug}/settings`);

    await cancelCompanyDeletion(ctx, other, { company: id });
    expect(await companyDeletionPlannedEmailFor(ctx, payload)).toBeNull();
  });
});

describe('while it’s planned', () => {
  it('is told only to the staff who may deactivate it, and can’t be reactivated', async () => {
    const { id, name, admin } = await deactivatedCompany();
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    await planCompanyDeletion(ctx, admin, {
      company: id,
      confirmName: name,
      deleteAccounts: false,
    });
    expect(await readCompanyDeletion(ctx, manager, id)).not.toBeNull();
    expect(await readCompanyDeletion(ctx, support, id)).toBeNull();
    await expect(
      setCompanyActive(ctx, manager, { companyId: id, active: true }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.deletion.cancelFirst' });
    await cancelCompanyDeletion(ctx, admin, { company: id });
    await setCompanyActive(ctx, manager, { companyId: id, active: true });
  });

  it('counts only the people who are at no other company and not on the staff', async () => {
    const { id, admin } = await deactivatedCompany();
    const elsewhere = await createCompany(db);
    await memberActor(db, id, 'admin');
    await memberActor(db, id, 'client');
    const both = await memberActor(db, id, 'watcher');
    await addMember(db, elsewhere.id, both.id, 'client');
    const staff = await staffActor(db, 'support');
    await addMember(db, id, staff.id, 'client');
    expect(await countAccountsOnlyAt(ctx, admin, id)).toBe(2);
  });
});

describe('startCompanyDeletion', () => {
  it('starts only what’s due, and then the company and its requests are gone for everyone', async () => {
    const { id, name, admin } = await deactivatedCompany();
    const stored = await storeRequest(db, id, { title: SECRET });
    const person = await memberActor(db, id, 'admin');
    // A request elsewhere that the staff linked to one of its requests.
    const elsewhere = await storeRequest(db, (await createCompany(db)).id);
    const [lower, higher] = [stored.id, elsewhere.id].sort();
    await db.insert(requestLink).values({ requestId: lower ?? '', otherRequestId: higher ?? '' });
    expect(await startCompanyDeletion(ctx, id)).toBe(false);
    await planCompanyDeletion(ctx, admin, {
      company: id,
      confirmName: name,
      deleteAccounts: false,
    });
    expect(await startCompanyDeletion(ctx, id)).toBe(false);
    await makeDue(id);
    expect(await startCompanyDeletion(ctx, id)).toBe(true);
    expect(await startCompanyDeletion(ctx, id)).toBe(true);

    await expect(getCompanyAccess(db, admin, id)).rejects.toMatchObject({ code: 'not_found' });
    // It's nobody's company any more.
    expect((await actorFor(db, person.id)).memberships).toEqual({});
    expect((await getRequest(ctx, admin, String(elsewhere.number))).links).toEqual([]);
    expect((await listCompanies(ctx, admin)).items.map(({ id: listed }) => listed)).not.toContain(
      id,
    );
    await expect(getRequest(ctx, admin, String(stored.number))).rejects.toMatchObject({
      code: 'not_found',
    });
    expect((await listRequests(ctx, admin)).items.map(({ id: listed }) => listed)).not.toContain(
      stored.id,
    );
    await expect(cancelCompanyDeletion(ctx, admin, { company: id })).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('at the same moment', () => {
  it('plans only a company that stays deactivated, and reactivates only one without a plan', async () => {
    const { id, name, admin } = await deactivatedCompany();
    const manager = await staffActor(db, 'manager');
    const input = { company: id, confirmName: name, deleteAccounts: false };

    const reactivatedFirst = await atTheSameMoment(
      db,
      async (tx) => {
        await tx.select().from(company).where(eq(company.id, id)).for('no key update');
        await tx.update(company).set({ deactivatedAt: null }).where(eq(company.id, id));
      },
      () => planCompanyDeletion(ctx, admin, input),
    );
    expect(reactivatedFirst.second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.deletion.deactivateFirst' },
    });

    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, id));
    const plannedFirst = await atTheSameMoment(
      db,
      async (tx) => {
        await tx.select().from(company).where(eq(company.id, id)).for('no key update');
        await tx
          .insert(plannedDeletion)
          .values({ companyId: id, plannedBy: admin.id, dueAt: new Date(Date.now() + 60_000) });
      },
      () => setCompanyActive(ctx, manager, { companyId: id, active: true }),
    );
    expect(plannedFirst.second).toMatchObject({
      status: 'rejected',
      reason: { key: 'errors.deletion.cancelFirst' },
    });
  });

  it('starts only what’s still planned, and cancels only what hasn’t started', async () => {
    const { id, name, admin } = await deactivatedCompany();
    const input = { company: id, confirmName: name, deleteAccounts: false };
    await planCompanyDeletion(ctx, admin, input);
    await db
      .update(plannedDeletion)
      .set({ dueAt: minutesAgo(1) })
      .where(eq(plannedDeletion.companyId, id));

    const cancelledFirst = await atTheSameMoment(
      db,
      async (tx) => {
        await tx.select().from(company).where(eq(company.id, id)).for('no key update');
        await tx.delete(plannedDeletion).where(eq(plannedDeletion.companyId, id));
      },
      () => startCompanyDeletion(ctx, id),
    );
    expect(cancelledFirst.second).toEqual({ status: 'fulfilled', value: false });

    await planCompanyDeletion(ctx, admin, input);
    const startedFirst = await atTheSameMoment(
      db,
      (tx) => tx.update(company).set({ deletionStartedAt: new Date() }).where(eq(company.id, id)),
      () => cancelCompanyDeletion(ctx, admin, { company: id }),
    );
    expect(startedFirst.second).toMatchObject({
      status: 'rejected',
      reason: { code: 'not_found' },
    });
    expect(
      await db.select().from(plannedDeletion).where(eq(plannedDeletion.companyId, id)),
    ).toHaveLength(1);
  });
});
