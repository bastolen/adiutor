/**
 * @file Integration tests for the job deleting a company for good once its
 * planned deletion is due (decision 0104): it leaves nothing of it but its
 * logged time, which stays in the hours report as "Deleted companies", and
 * its name on its audit events; the accounts of the people only there go
 * when that was chosen, each told as deleting an account tells them, and
 * staff and people at another company stay.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  auditEvent,
  company,
  deletedFile,
  membership,
  plannedDeletion,
  request,
  requestTime,
  user,
} from '@/db/schema';

import {
  addMember,
  atTheSameMoment,
  auditEvents,
  createCompany,
  createStaffSettings,
  memberActor,
  minutesAgo,
  saveSettings,
  setupTestContext,
  staffActor,
  storeAttachment,
  storeBundle,
  storeRequest,
  storeTime,
  tablesWith,
} from '../../../../tests/integration/helpers';
import { listAuditLog } from '../../audit';
import { getHoursReport } from '../../hours';
import {
  eraseNextAccountOf,
  planCompanyDeletion,
  startCompanyDeletion,
} from '../../people/company-deletion';
import plannedDeletions from './planned-deletions';

const { ctx, db, storage, sent } = setupTestContext();

/** What's written everywhere in the company that's deleted, to look for afterwards. */
const SECRET = 'swordfish';

/**
 * A deactivated company whose deletion a staff Admin planned, due now.
 *
 * @param deleteAccounts - Whether the accounts of the people only there go too.
 * @param people - Adds the company's people before it's planned.
 * @returns The company and the staff Admin.
 */
async function dueCompany(
  deleteAccounts: boolean,
  people: (companyId: string) => Promise<void> = async () => {},
) {
  await createStaffSettings(db);
  await saveSettings(db, { 'hours.enabled': true });
  const stored = await createCompany(db, { name: `Adiutor Tests ${SECRET}`, deactivated: true });
  const admin = await staffActor(db, 'platform_admin');
  await people(stored.id);
  await planCompanyDeletion(ctx, admin, {
    company: stored.id,
    confirmName: stored.name,
    deleteAccounts,
  });
  await db
    .update(plannedDeletion)
    .set({ dueAt: minutesAgo(1) })
    .where(eq(plannedDeletion.companyId, stored.id));
  return { ...stored, admin };
}

/**
 * Runs the job with a minute to go.
 *
 * @returns What it counted.
 */
async function run() {
  const { summary } = await plannedDeletions.run(ctx, {
    deadline: new Date(Date.now() + 60_000),
  });
  return summary;
}

describe('planned-deletions, for a company', () => {
  it('leaves nothing of it but its time, in the report as Deleted companies, and its name in the log', async () => {
    const other = await createCompany(db);
    const kept = await storeRequest(db, other.id);
    let personId = '';
    let fileId = '';
    const { id, name, admin } = await dueCompany(false, async (companyId) => {
      personId = (await memberActor(db, companyId, 'admin')).id;
      const doomed = await storeRequest(db, companyId, { title: SECRET, description: SECRET });
      fileId = await storeAttachment(db, storage, { requestId: doomed.id, name: `${SECRET}.txt` });
      await storeBundle(db, companyId);
      const worker = await staffActor(db, 'support');
      await storeTime(db, doomed.id, worker.id, {
        minutes: 90,
        workedOn: new Date().toISOString().slice(0, 10),
      });
    });
    const before = await getHoursReport(ctx, admin);
    expect(before.deletedCompanies).toBeNull();

    expect(await run()).toMatchObject({
      deletedCompanies: 1,
      deletedRequests: 1,
      deletedAccounts: 0,
    });

    // Only the audit log says its name.
    expect(await tablesWith(db, SECRET)).toEqual(['audit_event']);
    expect(await tablesWith(db, id)).toEqual([]);
    expect(await db.select({ id: deletedFile.attachmentId }).from(deletedFile)).toEqual([
      { id: fileId },
    ]);
    expect(await db.select({ id: request.id }).from(request)).toEqual([{ id: kept.id }]);
    expect(await db.select({ id: company.id }).from(company).where(eq(company.id, id))).toEqual([]);
    // The person stays, without the company.
    expect(await tablesWith(db, personId)).toContain('user');
    // The time stays, without its request or company, and so do the report's totals but the
    // bundle's.
    expect(
      await db
        .select({ requestId: requestTime.requestId, companyId: requestTime.companyId })
        .from(requestTime),
    ).toEqual([{ requestId: null, companyId: null }]);
    const after = await getHoursReport(ctx, admin);
    expect(after.months.map(({ logged, counted }) => ({ logged, counted }))).toEqual(
      before.months.map(({ logged, counted }) => ({ logged, counted })),
    );
    expect(after.deletedCompanies).toMatchObject({ logged: 90 });
    expect(after.internal).toBeNull();

    // The log still says which company its events were about.
    const named = await db
      .select({ action: auditEvent.action })
      .from(auditEvent)
      .where(eq(auditEvent.companyName, name));
    expect(named.map(({ action }) => action)).toEqual(
      expect.arrayContaining(['company_deletion_planned', 'company_deleted']),
    );
    const log = await listAuditLog(ctx, admin, { search: SECRET });
    expect(log.items.map((entry) => entry.company)).toContainEqual({ id: null, name });
    // Nothing is left to do.
    expect(await run()).toMatchObject({ deletedCompanies: 0, deletedRequests: 0 });
  });

  it('deletes the accounts of the people only there, when chosen, and tells each of them', async () => {
    const ids: Record<'only' | 'both' | 'staff', string> = { only: '', both: '', staff: '' };
    const { admin } = await dueCompany(true, async (companyId) => {
      const elsewhere = await createCompany(db);
      ids.only = (await memberActor(db, companyId, 'admin', 'only@adiutor.test')).id;
      ids.both = (await memberActor(db, companyId, 'client')).id;
      await addMember(db, elsewhere.id, ids.both, 'client');
      ids.staff = (await staffActor(db, 'support')).id;
      await addMember(db, companyId, ids.staff, 'client');
    });
    sent.length = 0;

    expect(await run()).toMatchObject({ deletedCompanies: 1, deletedAccounts: 1 });

    const left = (await db.select({ id: user.id }).from(user)).map(({ id }) => id);
    expect(left).not.toContain(ids.only);
    expect(left).toEqual(expect.arrayContaining([ids.both, ids.staff, admin.id]));
    expect(sent.map(({ to }) => to)).toEqual(['only@adiutor.test']);
    expect(await auditEvents(db, { action: 'account_deleted' })).toEqual([
      expect.objectContaining({ actorUserId: null }),
    ]);
  });

  it('keeps the accounts when that wasn’t chosen', async () => {
    let onlyId = '';
    await dueCompany(false, async (companyId) => {
      onlyId = (await memberActor(db, companyId, 'admin')).id;
    });
    expect(await run()).toMatchObject({ deletedCompanies: 1, deletedAccounts: 0 });
    expect(await tablesWith(db, onlyId)).toContain('user');
  });

  it('keeps the account of someone who joins another company while the job waits for them', async () => {
    let personId = '';
    const { id } = await dueCompany(true, async (companyId) => {
      personId = (await memberActor(db, companyId, 'client')).id;
    });
    const elsewhere = await createCompany(db);
    expect(await startCompanyDeletion(ctx, id)).toBe(true);

    const joined = await atTheSameMoment(
      db,
      async (tx) => {
        // As adding a member does: the person's row shared, then the membership.
        await tx.select({ id: user.id }).from(user).where(eq(user.id, personId)).for('share');
        await tx
          .insert(membership)
          .values({ companyId: elsewhere.id, userId: personId, role: 'client' });
      },
      () => eraseNextAccountOf(ctx, id),
    );
    expect(joined.second).toEqual({ status: 'fulfilled', value: null });
    expect(await tablesWith(db, personId)).toContain('user');
  });
});
