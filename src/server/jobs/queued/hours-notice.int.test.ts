/**
 * @file Integration tests for the queued email about a company's reserved
 * hours (`hours-notice`, decision 0071): it goes to the person it names, in
 * their language, with the company's balance and the bundle as they are
 * when it's sent and the link to the company's Hours tab; it's skipped when
 * logging time or that email is off, the company is gone or deactivated, the
 * person is no longer one to tell, the bundle was removed, the balance no
 * longer stands as the news says, or a bundle about to expire has a new
 * last day or nothing left.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { company, hoursBundle, membership, user } from '@/db/schema';
import type { HoursNoticeKind } from '@/lib/hours';

import {
  memberActor,
  createCompany,
  saveSettings,
  sendQueuedEmails,
  setUserLocale,
  setupTestContext,
  staffActor,
  storeBundle,
  storeRequest,
  storeTime,
} from '../../../../tests/integration/helpers';
import { queueJob } from '../../queue';
import hoursNoticeJob from './hours-notice';

const { ctx, db, sent } = setupTestContext();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, { 'hours.enabled': true });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * A company whose bundle of 10 hours from 1 November 2026 to 8 January 2027
 * (reference RES-0042) has 1 hour 30 minutes left, which is low, with an
 * Admin and a request.
 *
 * @returns The company, its Admin and its bundle.
 */
async function setUp() {
  const tests = await createCompany(db, {
    name: 'Adiutor Tests Alpha',
    slug: 'adiutor-tests-alpha',
  });
  const admin = await memberActor(db, tests.id, 'admin', 'avery@adiutor.test');
  const request = await storeRequest(db, tests.id);
  const bundle = await storeBundle(db, tests.id, {
    endsOn: '2027-01-08',
    reference: 'RES-0042',
    addedToldAt: new Date(),
    expiryToldFor: '2027-01-08',
  });
  await storeTime(db, request.id, admin.id, { minutes: 510 });
  return { tests, admin, bundle };
}

/**
 * Queues the email about reserved hours for the company's Admin, as the
 * check would, and sends what waits.
 *
 * @param companyId - The company.
 * @param recipientId - The Admin.
 * @param kind - What it tells of.
 * @param bundleId - The bundle, for news about one.
 * @returns The queue's runs.
 */
async function queueAndSend(
  companyId: string,
  recipientId: string,
  kind: HoursNoticeKind,
  bundleId: string | null = null,
) {
  await queueJob(db, hoursNoticeJob, {
    recipientId,
    audience: 'company',
    companyId,
    kind,
    bundleId,
  });
  return sendQueuedEmails(ctx, [hoursNoticeJob]);
}

/** What the queue's run says when the one email was skipped. */
const SKIPPED = [expect.objectContaining({ summary: expect.objectContaining({ skipped: 1 }) })];

describe('the hours-notice job', () => {
  it('tells an Admin their company runs low, with the link to its Hours tab', async () => {
    const { tests, admin } = await setUp();

    await queueAndSend(tests.id, admin.id, 'low');

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('avery@adiutor.test');
    expect(sent[0]?.subject).toBe('Adiutor Tests Alpha is running low on reserved hours');
    expect(sent[0]?.text).toContain(
      'Adiutor Tests Alpha has 1 h 30 min of reserved hours left: less than 2 h, below which they count as low.',
    );
    expect(sent[0]?.text).toContain('https://adiutor.test/companies/adiutor-tests-alpha/hours');
    expect(sent[0]?.text).toContain('because you’re an Admin of Adiutor Tests Alpha');
  });

  it('shows a bundle about to expire as it is when it’s sent, in the recipient’s language', async () => {
    const { tests, admin, bundle } = await setUp();
    await setUserLocale(db, admin.id, 'nl-NL');

    await queueAndSend(tests.id, admin.id, 'expiring', bundle);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toContain('Adiutor Tests Alpha');
    expect(sent[0]?.text).toContain('RES-0042');
    expect(sent[0]?.text).toContain('1 u 30 min');
  });

  it('tells the staff who chose it that hours were added', async () => {
    const { tests, bundle } = await setUp();
    const finance = await staffActor(db, 'finance', 'finn@adiutor.test');
    await db.update(user).set({ staffHoursEmails: true }).where(eq(user.id, finance.id));

    await queueJob(db, hoursNoticeJob, {
      recipientId: finance.id,
      audience: 'staff',
      companyId: tests.id,
      kind: 'added',
      bundleId: bundle,
    });
    await sendQueuedEmails(ctx, [hoursNoticeJob]);

    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('finn@adiutor.test');
    expect(sent[0]?.subject).toBe('Reserved hours added for Adiutor Tests Alpha');
    expect(sent[0]?.text).toContain('RES-0042');
    expect(sent[0]?.text).toContain('because you turned on emails about reserved hours');
  });

  it('is skipped while logging time is off, or that email is switched off', async () => {
    const { tests, admin } = await setUp();
    await saveSettings(db, { 'hours.enabled': false });
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);

    await saveSettings(db, { 'hours.enabled': true, 'hours.email_low': false });
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);
    expect(sent).toEqual([]);
  });

  it('is skipped for a deactivated company, or one that’s gone', async () => {
    const { tests, admin } = await setUp();
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, tests.id));
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);

    await db.delete(company).where(eq(company.id, tests.id));
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);
    expect(sent).toEqual([]);
  });

  it('is skipped for someone who is no longer one to tell', async () => {
    const { tests, admin } = await setUp();
    await db.update(user).set({ hoursEmails: false }).where(eq(user.id, admin.id));
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);

    await db.update(user).set({ hoursEmails: true }).where(eq(user.id, admin.id));
    await db.update(membership).set({ role: 'client' }).where(eq(membership.userId, admin.id));
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);

    // No longer a member, or deactivated.
    await db.delete(membership).where(eq(membership.userId, admin.id));
    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);
    const colleague = await memberActor(db, tests.id, 'admin');
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, colleague.id));
    expect(await queueAndSend(tests.id, colleague.id, 'low')).toEqual(SKIPPED);

    // The Admin of another company.
    const other = await createCompany(db, { name: 'Adiutor Tests Beta' });
    const otherAdmin = await memberActor(db, other.id, 'admin');
    expect(await queueAndSend(tests.id, otherAdmin.id, 'low')).toEqual(SKIPPED);

    // Staff who no longer keep reserved hours.
    const support = await staffActor(db, 'support');
    await db.update(user).set({ staffHoursEmails: true }).where(eq(user.id, support.id));
    await queueJob(db, hoursNoticeJob, {
      recipientId: support.id,
      audience: 'staff',
      companyId: tests.id,
      kind: 'low',
      bundleId: null,
    });
    expect(await sendQueuedEmails(ctx, [hoursNoticeJob])).toEqual(SKIPPED);
    expect(sent).toEqual([]);
  });

  it('is skipped once the balance no longer stands as the news says', async () => {
    const { tests, admin } = await setUp();
    // Hours added meanwhile.
    await storeBundle(db, tests.id, { addedToldAt: new Date() });

    expect(await queueAndSend(tests.id, admin.id, 'low')).toEqual(SKIPPED);
    expect(await queueAndSend(tests.id, admin.id, 'usedUp')).toEqual(SKIPPED);
    expect(sent).toEqual([]);
  });

  it('is skipped for a removed bundle, or one that no longer expires as warned of', async () => {
    const { tests, admin, bundle } = await setUp();
    await db.update(hoursBundle).set({ endsOn: '2027-01-07' }).where(eq(hoursBundle.id, bundle));
    expect(await queueAndSend(tests.id, admin.id, 'expiring', bundle)).toEqual(SKIPPED);

    await db.update(hoursBundle).set({ removedAt: new Date() }).where(eq(hoursBundle.id, bundle));
    expect(await queueAndSend(tests.id, admin.id, 'added', bundle)).toEqual(SKIPPED);
    expect(sent).toEqual([]);
  });

  it('is skipped for a bundle about to expire with nothing left', async () => {
    const { tests, admin, bundle } = await setUp();
    const request = await storeRequest(db, tests.id);
    await storeTime(db, request.id, admin.id, { minutes: 90 });

    expect(await queueAndSend(tests.id, admin.id, 'expiring', bundle)).toEqual(SKIPPED);
    expect(sent).toEqual([]);
  });
});
