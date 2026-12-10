/**
 * @file Integration tests for the `reserved-hours` job's check of every
 * company with a bundle (decision 0071): the first sight of a company tells
 * nothing of its balance; a fall to low or used up is told only when logged
 * time caused it, once; a bundle is told of once when it's added (not to
 * whoever added it) and once per last day when it's about to expire with
 * hours left; and the check notes what it saw and told of all the same
 * while an email is switched off or the company is deactivated, so nothing
 * old is told later. Who is told, and as whom, is checked here too. What
 * the emails show when they're sent is in the `hours-notice` job's tests.
 */
import { and, asc, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  company,
  companyHours,
  hoursBundle,
  hoursBundleVersion,
  queuedJob,
  user,
} from '@/db/schema';
import type { HoursNoticePayload } from '@/server/queue';

import {
  addMember,
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
  storeBundle,
  storeRequest,
  storeTime,
} from '../../../tests/integration/helpers';
import { checkHoursNotices } from './notices';

const { ctx, db } = setupTestContext();

/** A deadline no test reaches. */
const LATER = new Date('2030-01-01T00:00:00Z');

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, { 'hours.enabled': true });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * The emails about reserved hours waiting in the queue, in the order they
 * were queued.
 *
 * @returns Their payloads.
 */
async function queuedNotices(): Promise<HoursNoticePayload[]> {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(and(eq(queuedJob.kind, 'hours-notice'), eq(queuedJob.status, 'queued')))
    .orderBy(asc(queuedJob.createdAt), asc(queuedJob.id));
  // The queue checked each payload against the kind's schema when it was queued.
  return rows.map(({ payload }) => payload as unknown as HoursNoticePayload);
}

/**
 * Empties the queue, so a test can look at what the next check queues.
 */
async function emptyQueue(): Promise<void> {
  await db.delete(queuedJob);
}

/**
 * Checks every company as the job does and empties the queue, for a test's
 * first look that notes what it sees.
 */
async function checkFirst(): Promise<void> {
  await checkHoursNotices(ctx, LATER);
  await emptyQueue();
}

/**
 * Turns on, or off, the emails about reserved hours for a staff member.
 *
 * @param userId - The staff member.
 * @param on - Whether they get them.
 */
async function staffEmails(userId: string, on = true): Promise<void> {
  await db.update(user).set({ staffHoursEmails: on }).where(eq(user.id, userId));
}

/**
 * A company with an Admin, a Client and a Watcher, a request, and a bundle
 * of 10 hours from 1 November 2026 without a last day that was told of
 * already; on the staff someone in Finance who chose the emails, and a
 * Manager and Support who didn't (Support can't).
 *
 * @returns The company, its people, its request and its bundle.
 */
async function setUp() {
  const tests = await createCompany(db, { name: 'Adiutor Tests Alpha' });
  const admin = await memberActor(db, tests.id, 'admin', 'avery@adiutor.test');
  await memberActor(db, tests.id, 'client', 'casey@adiutor.test');
  await memberActor(db, tests.id, 'watcher', 'wren@adiutor.test');
  const finance = await staffActor(db, 'finance', 'finn@adiutor.test');
  await staffEmails(finance.id);
  const manager = await staffActor(db, 'manager', 'morgan@adiutor.test');
  const support = await staffActor(db, 'support', 'sky@adiutor.test');
  await staffEmails(support.id);
  const request = await storeRequest(db, tests.id);
  const bundle = await storeBundle(db, tests.id, { addedToldAt: new Date() });
  return { tests, admin, finance, manager, support, request, bundle };
}

/**
 * What a company's row of what was last seen holds.
 *
 * @param companyId - The company.
 * @returns Its level and counted minutes, or `undefined` without a row.
 */
async function lastSeen(companyId: string) {
  const [row] = await db
    .select({ level: companyHours.level, countedMinutes: companyHours.countedMinutes })
    .from(companyHours)
    .where(eq(companyHours.companyId, companyId));
  return row;
}

/**
 * What a bundle notes of what it was told of.
 *
 * @param bundleId - The bundle.
 * @returns Whether it was told of as added, and the last day it was warned of.
 */
async function toldOf(bundleId: string) {
  const [row] = await db
    .select({ addedToldAt: hoursBundle.addedToldAt, expiryToldFor: hoursBundle.expiryToldFor })
    .from(hoursBundle)
    .where(eq(hoursBundle.id, bundleId));
  return { added: row?.addedToldAt !== null, expiryToldFor: row?.expiryToldFor ?? null };
}

describe('the check of reserved hours', () => {
  it('does nothing while logging time is off', async () => {
    const { tests, admin, request } = await setUp();
    await storeTime(db, request.id, admin.id, { minutes: 600 });
    await saveSettings(db, { 'hours.enabled': false });

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 0, notices: 0 });
    expect(await lastSeen(tests.id)).toBeUndefined();
    expect(await queuedNotices()).toEqual([]);
  });

  it('notes a company the first time it sees it, and tells nothing of its balance', async () => {
    const { tests, admin, request } = await setUp();
    await storeTime(db, request.id, admin.id, { minutes: 500 });

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await lastSeen(tests.id)).toEqual({ level: 'low', countedMinutes: 500 });
    expect(await queuedNotices()).toEqual([]);
  });

  it('tells the Admins and the staff who chose it once logged time makes the hours run low', async () => {
    const { tests, admin, finance, request } = await setUp();
    await storeTime(db, request.id, admin.id, { minutes: 400 });
    await checkFirst();
    // Time that doesn't count, and removed time, change nothing.
    await storeTime(db, request.id, admin.id, { minutes: 300, counts: false });
    await storeTime(db, request.id, admin.id, { minutes: 300, removedAt: new Date() });
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });

    await storeTime(db, request.id, admin.id, { minutes: 100 });

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 2 });
    // Neither the Client, the Watcher, the Manager who didn't choose them nor Support.
    expect(await queuedNotices()).toEqual([
      {
        recipientId: finance.id,
        audience: 'staff',
        companyId: tests.id,
        kind: 'low',
        bundleId: null,
      },
      {
        recipientId: admin.id,
        audience: 'company',
        companyId: tests.id,
        kind: 'low',
        bundleId: null,
      },
    ]);
    expect(await lastSeen(tests.id)).toEqual({ level: 'low', countedMinutes: 500 });

    // Told once: more time while it's low tells nothing new.
    await emptyQueue();
    await storeTime(db, request.id, admin.id, { minutes: 30 });
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
  });

  it('tells that the hours are used up, from enough or from low', async () => {
    const { tests, admin, request } = await setUp();
    await storeTime(db, request.id, admin.id, { minutes: 400 });
    await checkFirst();

    await storeTime(db, request.id, admin.id, { minutes: 300 });
    await checkHoursNotices(ctx, LATER);

    // Only that they're used up, not that they ran low on the way.
    expect((await queuedNotices()).map(({ kind }) => kind)).toEqual(['usedUp', 'usedUp']);
    expect(await lastSeen(tests.id)).toEqual({ level: 'usedUp', countedMinutes: 700 });
  });

  it('tells nothing when the hours fall without more logged time, and notes the new level', async () => {
    const tests = await createCompany(db, { name: 'Adiutor Tests Alpha' });
    const admin = await memberActor(db, tests.id, 'admin');
    const request = await storeRequest(db, tests.id);
    // The bundle that ends first is used first: 300 of its 600 minutes, and 100 of the other.
    const ending = await storeBundle(db, tests.id, {
      endsOn: '2026-12-10',
      addedToldAt: new Date(),
      expiryToldFor: '2026-12-10',
    });
    const lasting = await storeBundle(db, tests.id, { minutes: 100, addedToldAt: new Date() });
    await storeTime(db, request.id, admin.id, { minutes: 300 });
    await checkFirst();
    expect(await lastSeen(tests.id)).toEqual({ level: 'enough', countedMinutes: 300 });

    // A raised low limit.
    await saveSettings(db, { 'hours.low_minutes': 500 });
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await lastSeen(tests.id)).toEqual({ level: 'low', countedMinutes: 300 });
    await saveSettings(db, { 'hours.low_minutes': 120 });
    await checkHoursNotices(ctx, LATER);

    // Hours that expire: 100 minutes are left.
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await lastSeen(tests.id)).toEqual({ level: 'low', countedMinutes: 300 });

    // A removed bundle.
    await db.update(hoursBundle).set({ removedAt: new Date() }).where(eq(hoursBundle.id, lasting));
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await lastSeen(tests.id)).toEqual({ level: 'usedUp', countedMinutes: 300 });
    expect(await toldOf(ending)).toEqual({ added: true, expiryToldFor: '2026-12-10' });
    expect(await queuedNotices()).toEqual([]);
  });

  it('tells of hours added, but not the staff member who added them', async () => {
    const { tests, admin, finance } = await setUp();
    const manager = await staffActor(db, 'manager', 'max@adiutor.test');
    await staffEmails(manager.id);
    await checkFirst();

    const added = await storeBundle(db, tests.id, { minutes: 1200, startsOn: '2026-12-01' });
    await db
      .update(hoursBundleVersion)
      .set({ userId: finance.id })
      .where(eq(hoursBundleVersion.bundleId, added));

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 2 });
    expect(await queuedNotices()).toEqual([
      {
        recipientId: manager.id,
        audience: 'staff',
        companyId: tests.id,
        kind: 'added',
        bundleId: added,
      },
      {
        recipientId: admin.id,
        audience: 'company',
        companyId: tests.id,
        kind: 'added',
        bundleId: added,
      },
    ]);
    expect(await toldOf(added)).toEqual({ added: true, expiryToldFor: null });

    await emptyQueue();
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
  });

  it('tells of the first bundle of a company it hasn’t seen yet', async () => {
    const tests = await createCompany(db, { name: 'Adiutor Tests Beta' });
    const admin = await memberActor(db, tests.id, 'admin');
    const bundle = await storeBundle(db, tests.id);

    await checkHoursNotices(ctx, LATER);

    expect(await queuedNotices()).toEqual([
      {
        recipientId: admin.id,
        audience: 'company',
        companyId: tests.id,
        kind: 'added',
        bundleId: bundle,
      },
    ]);
  });

  it('warns once of a bundle about to expire while it has hours left, and again for a new last day', async () => {
    const { tests, admin, request } = await setUp();
    // 30 days from today: within the warning.
    const expiring = await storeBundle(db, tests.id, {
      minutes: 300,
      startsOn: '2026-10-01',
      endsOn: '2027-01-08',
      addedToldAt: new Date(),
    });
    // 31 days from today: not yet.
    const later = await storeBundle(db, tests.id, {
      startsOn: '2026-10-01',
      endsOn: '2027-01-09',
      addedToldAt: new Date(),
    });
    // Used up, so nothing would expire.
    const usedUp = await storeBundle(db, tests.id, {
      minutes: 60,
      startsOn: '2026-09-01',
      endsOn: '2026-12-20',
      addedToldAt: new Date(),
    });
    await storeTime(db, request.id, admin.id, { workedOn: '2026-09-15', minutes: 60 });

    await checkHoursNotices(ctx, LATER);

    expect((await queuedNotices()).map(({ kind, bundleId }) => ({ kind, bundleId }))).toEqual([
      { kind: 'expiring', bundleId: expiring },
      { kind: 'expiring', bundleId: expiring },
    ]);
    expect(await toldOf(expiring)).toEqual({ added: true, expiryToldFor: '2027-01-08' });
    expect(await toldOf(later)).toEqual({ added: true, expiryToldFor: null });
    expect(await toldOf(usedUp)).toEqual({ added: true, expiryToldFor: null });

    await emptyQueue();
    await checkHoursNotices(ctx, LATER);
    expect(await queuedNotices()).toEqual([]);

    await db.update(hoursBundle).set({ endsOn: '2027-01-05' }).where(eq(hoursBundle.id, expiring));
    await checkHoursNotices(ctx, LATER);
    expect((await queuedNotices()).map(({ kind }) => kind)).toEqual(['expiring', 'expiring']);
    expect(await toldOf(expiring)).toEqual({ added: true, expiryToldFor: '2027-01-05' });
  });

  it('tells only that a bundle was added when it already ends soon', async () => {
    const { tests } = await setUp();
    await checkFirst();
    const added = await storeBundle(db, tests.id, { startsOn: '2026-12-01', endsOn: '2026-12-20' });

    await checkHoursNotices(ctx, LATER);
    expect((await queuedNotices()).map(({ kind }) => kind)).toEqual(['added', 'added']);
    expect(await toldOf(added)).toEqual({ added: true, expiryToldFor: '2026-12-20' });

    await emptyQueue();
    await checkHoursNotices(ctx, LATER);
    expect(await queuedNotices()).toEqual([]);
  });

  it('notes what it sees while an email is switched off, so turning it on tells nothing old', async () => {
    const { tests, admin, request } = await setUp();
    await storeTime(db, request.id, admin.id, { minutes: 400 });
    await checkFirst();
    await saveSettings(db, { 'hours.email_low': false, 'hours.email_added': false });
    await storeTime(db, request.id, admin.id, { minutes: 100 });
    const added = await storeBundle(db, tests.id, { startsOn: '2027-01-01' });

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await toldOf(added)).toEqual({ added: true, expiryToldFor: null });

    await saveSettings(db, { 'hours.email_low': true, 'hours.email_added': true });
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await queuedNotices()).toEqual([]);
  });

  it('notes a deactivated company and tells nobody, so reactivating it tells nothing old', async () => {
    const { tests, admin, request } = await setUp();
    await storeTime(db, request.id, admin.id, { minutes: 400 });
    await checkFirst();
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, tests.id));
    await storeTime(db, request.id, admin.id, { minutes: 700 });
    const added = await storeBundle(db, tests.id, { startsOn: '2027-01-01' });

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await lastSeen(tests.id)).toEqual({ level: 'usedUp', countedMinutes: 1100 });
    expect(await toldOf(added)).toEqual({ added: true, expiryToldFor: null });

    await db.update(company).set({ deactivatedAt: null }).where(eq(company.id, tests.id));
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
    expect(await queuedNotices()).toEqual([]);
  });

  it('forgets a company without bundles, which starts afresh with its next one', async () => {
    const { tests, bundle } = await setUp();
    await checkFirst();
    expect(await lastSeen(tests.id)).toBeDefined();

    await db.update(hoursBundle).set({ removedAt: new Date() }).where(eq(hoursBundle.id, bundle));
    await checkHoursNotices(ctx, LATER);

    expect(await lastSeen(tests.id)).toBeUndefined();
    // Not looked at again until it has a bundle.
    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 0, notices: 0 });
  });

  it('tells someone who keeps reserved hours and is an Admin of the company only as staff', async () => {
    const { tests } = await setUp();
    const both = await staffActor(db, 'platform_admin', 'blake@adiutor.test');
    await addMember(db, tests.id, both.id, 'admin');
    // Support doesn't keep reserved hours, so an Admin on its staff is told as an Admin.
    const support = await staffActor(db, 'support', 'sam@adiutor.test');
    await addMember(db, tests.id, support.id, 'admin');
    await checkFirst();

    await storeBundle(db, tests.id, { startsOn: '2027-01-01' });
    await checkHoursNotices(ctx, LATER);
    /**
     * As whom someone is told, in the queue's order.
     *
     * @param userId - The person.
     * @returns The audiences of their emails.
     */
    const told = async (userId: string) =>
      (await queuedNotices())
        .filter(({ recipientId }) => recipientId === userId)
        .map(({ audience }) => audience);
    // Their choice is the staff's, which is off to begin with.
    expect(await told(both.id)).toEqual([]);
    expect(await told(support.id)).toEqual(['company']);

    await emptyQueue();
    await staffEmails(both.id);
    await storeBundle(db, tests.id, { startsOn: '2027-02-01' });
    await checkHoursNotices(ctx, LATER);
    expect(await told(both.id)).toEqual(['staff']);
  });

  it('tells no Admin who turned them off, and no deactivated account', async () => {
    const { tests, admin, finance } = await setUp();
    await checkFirst();
    await db.update(user).set({ hoursEmails: false }).where(eq(user.id, admin.id));
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, finance.id));

    await storeBundle(db, tests.id, { startsOn: '2027-01-01' });

    expect(await checkHoursNotices(ctx, LATER)).toEqual({ companies: 1, notices: 0 });
  });

  it('tells of a new company’s bundle once when two checks run at the same moment', async () => {
    const tests = await createCompany(db, { name: 'Adiutor Tests Beta' });
    await memberActor(db, tests.id, 'admin');
    await storeBundle(db, tests.id);

    await Promise.all([checkHoursNotices(ctx, LATER), checkHoursNotices(ctx, LATER)]);

    expect((await queuedNotices()).map(({ kind }) => kind)).toEqual(['added']);
  });

  it('stops at its deadline', async () => {
    await setUp();

    expect(await checkHoursNotices(ctx, new Date('2026-12-09T11:00:00Z'))).toEqual({
      companies: 0,
      notices: 0,
    });
  });
});
