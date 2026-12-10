/**
 * @file Integration tests for the hours report on Reports (decisions 0066
 * and 0068): the hours reserved and the time logged, counted and not counted
 * per month and per company (for the 12 months or one of them), the time on
 * internal requests apart, what each company with a bundle has left and how
 * that table sorts, removed time and bundles left out, and who gets the
 * report and its files. Which roles may read it is in the authorization
 * matrix.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hoursBundle } from '@/db/schema';

import {
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
  storeBundle,
  storeRequest,
  storeTime,
} from '../../../tests/integration/helpers';
import { getHoursReport, showsHoursReport } from './report';

const { ctx, db } = setupTestContext();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, { 'hours.enabled': true });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Three companies and an internal request with their time and bundles:
 *
 * - Adiutor Tests: 10 hours from 1 November and 5 hours from 20 December
 *   (and a removed bundle), 90 minutes counted in November, 30 minutes that
 *   don't count in December, removed time, and time from before the report's
 *   months.
 * - Adiutor Tests B: no bundle, an hour counted in October.
 * - Adiutor Tests C, deactivated: an hour from 1 June, two hours counted in
 *   June, so an hour over.
 * - Adiutor Tests D: a bundle that starts in January.
 * - An internal request: 45 minutes in December, which never count.
 *
 * @returns The companies.
 */
async function setUp() {
  const support = await staffActor(db, 'support');
  const first = await createCompany(db);
  const second = await createCompany(db, { name: 'Adiutor Tests B' });
  const third = await createCompany(db, { name: 'Adiutor Tests C', deactivated: true });
  const fourth = await createCompany(db, { name: 'Adiutor Tests D' });
  const firstRequest = await storeRequest(db, first.id);
  const secondRequest = await storeRequest(db, second.id);
  const thirdRequest = await storeRequest(db, third.id);
  const internalRequest = await storeRequest(db, null);
  await storeBundle(db, first.id, { minutes: 600, startsOn: '2026-11-01' });
  await storeBundle(db, first.id, { minutes: 300, startsOn: '2026-12-20' });
  const removed = await storeBundle(db, first.id, { minutes: 6000, startsOn: '2026-11-01' });
  await db
    .update(hoursBundle)
    .set({ removedAt: new Date(), version: 2 })
    .where(eq(hoursBundle.id, removed));
  await storeBundle(db, third.id, { minutes: 60, startsOn: '2026-06-01' });
  await storeBundle(db, fourth.id, { minutes: 120, startsOn: '2027-01-15' });
  await storeTime(db, firstRequest.id, support.id, {
    workedOn: '2026-11-10',
    minutes: 80,
    roundedMinutes: 90,
    rounding: 15,
  });
  await storeTime(db, firstRequest.id, support.id, {
    workedOn: '2026-12-02',
    minutes: 30,
    counts: false,
    shown: true,
  });
  await storeTime(db, firstRequest.id, support.id, {
    workedOn: '2026-12-03',
    minutes: 500,
    removedAt: new Date(),
  });
  await storeTime(db, firstRequest.id, support.id, { workedOn: '2025-12-15', minutes: 200 });
  await storeTime(db, secondRequest.id, support.id, { workedOn: '2026-10-05', minutes: 60 });
  await storeTime(db, thirdRequest.id, support.id, { workedOn: '2026-06-15', minutes: 120 });
  await storeTime(db, internalRequest.id, support.id, {
    workedOn: '2026-12-01',
    minutes: 45,
    counts: false,
  });
  return { first, second, third, fourth };
}

describe('getHoursReport', () => {
  it('adds up each month of the report, this month first', async () => {
    await setUp();
    const report = await getHoursReport(ctx, await staffActor(db, 'support'));

    expect(report.months.map(({ month }) => month)).toEqual([
      '2026-12',
      '2026-11',
      '2026-10',
      '2026-09',
      '2026-08',
      '2026-07',
      '2026-06',
      '2026-05',
      '2026-04',
      '2026-03',
      '2026-02',
      '2026-01',
    ]);
    /**
     * One month's row of the report.
     *
     * @param which - The month, `YYYY-MM`.
     * @returns Its row.
     */
    const month = (which: string) => report.months.find(({ month: m }) => m === which);
    // The internal request's time and the time that doesn't count; the removed time left out.
    expect(month('2026-12')).toEqual({
      month: '2026-12',
      reserved: 300,
      logged: 75,
      counted: 0,
      notCounted: 75,
    });
    // Counted as it's rounded; the removed bundle left out.
    expect(month('2026-11')).toEqual({
      month: '2026-11',
      reserved: 600,
      logged: 90,
      counted: 90,
      notCounted: 0,
    });
    expect(month('2026-10')).toMatchObject({ reserved: 0, logged: 60, counted: 60 });
    expect(month('2026-06')).toMatchObject({ reserved: 60, logged: 120, counted: 120 });
    expect(month('2026-01')).toMatchObject({ reserved: 0, logged: 0 });
  });

  it('adds up each company in the 12 months, by name, with the internal requests apart', async () => {
    const { first, second, third } = await setUp();
    const report = await getHoursReport(ctx, await staffActor(db, 'finance'));

    expect(report.period).toEqual({ month: null, from: '2026-01-01', until: '2027-01-01' });
    expect(report.companies.total).toBe(3);
    expect(report.companies.items).toEqual([
      {
        id: first.id,
        name: 'Adiutor Tests',
        slug: first.slug,
        deactivated: false,
        reserved: 900,
        logged: 120,
        counted: 90,
        notCounted: 30,
      },
      {
        id: second.id,
        name: 'Adiutor Tests B',
        slug: second.slug,
        deactivated: false,
        reserved: 0,
        logged: 60,
        counted: 60,
        notCounted: 0,
      },
      {
        id: third.id,
        name: 'Adiutor Tests C',
        slug: third.slug,
        deactivated: true,
        reserved: 60,
        logged: 120,
        counted: 120,
        notCounted: 0,
      },
    ]);
    expect(report.internal).toEqual({ reserved: 0, logged: 45, counted: 0, notCounted: 45 });

    const backwards = await getHoursReport(ctx, await staffActor(db, 'finance'), {
      companies: { sort: 'name', dir: 'desc' },
    });
    expect(backwards.companies.items.map(({ name }) => name)).toEqual([
      'Adiutor Tests C',
      'Adiutor Tests B',
      'Adiutor Tests',
    ]);
  });

  it('sorts the companies by name ignoring case, as the other lists do', async () => {
    const support = await staffActor(db, 'support');
    const upper = await createCompany(db, { name: 'Adiutor Tests B' });
    const lower = await createCompany(db, { name: 'adiutor Tests A' });
    await Promise.all(
      [upper, lower].map(async (each) => {
        await storeBundle(db, each.id, { minutes: 60, startsOn: '2026-12-01' });
        const own = await storeRequest(db, each.id);
        await storeTime(db, own.id, support.id, { workedOn: '2026-12-02' });
      }),
    );
    const finance = await staffActor(db, 'finance');

    const report = await getHoursReport(ctx, finance);
    const byName = await getHoursReport(ctx, finance, { balances: { sort: 'name', dir: 'asc' } });

    // Byte order would put every capital first.
    expect(report.companies.items.map(({ name }) => name)).toEqual([
      'adiutor Tests A',
      'Adiutor Tests B',
    ]);
    expect(byName.balances.items.map(({ name }) => name)).toEqual([
      'adiutor Tests A',
      'Adiutor Tests B',
    ]);
  });

  it('narrows the companies to one month of the report, and ignores any other', async () => {
    const { first } = await setUp();
    const support = await staffActor(db, 'support');

    const november = await getHoursReport(ctx, support, { month: '2026-11' });
    expect(november.period).toEqual({ month: '2026-11', from: '2026-11-01', until: '2026-12-01' });
    expect(november.companies.items).toEqual([
      expect.objectContaining({ id: first.id, reserved: 600, logged: 90, counted: 90 }),
    ]);
    expect(november.internal).toBeNull();
    // The months stay the report's own.
    expect(november.months).toHaveLength(12);

    // A bundle that starts later this month counts as reserved in it; internal time stays apart.
    const december = await getHoursReport(ctx, support, { month: '2026-12' });
    expect(december.companies.items).toEqual([
      expect.objectContaining({
        id: first.id,
        reserved: 300,
        logged: 30,
        counted: 0,
        notCounted: 30,
      }),
    ]);
    expect(december.internal).toEqual({ reserved: 0, logged: 45, counted: 0, notCounted: 45 });

    const outside = await getHoursReport(ctx, support, { month: '2025-12' });
    expect(outside.period.month).toBeNull();
    expect(outside.companies.total).toBe(3);
  });

  it('shows what each company with a bundle has left, the least first, unstarted ones last', async () => {
    const { first, third, fourth } = await setUp();
    const admin = await staffActor(db, 'platform_admin');
    const report = await getHoursReport(ctx, admin);

    expect(report.lowMinutes).toBe(120);
    expect(report.balances.items).toEqual([
      {
        id: third.id,
        name: 'Adiutor Tests C',
        slug: third.slug,
        deactivated: true,
        started: true,
        left: -60,
        upcoming: 0,
        level: 'usedUp',
      },
      {
        id: first.id,
        name: 'Adiutor Tests',
        slug: first.slug,
        deactivated: false,
        started: true,
        left: 510,
        upcoming: 300,
        level: 'enough',
      },
      {
        id: fourth.id,
        name: 'Adiutor Tests D',
        slug: fourth.slug,
        deactivated: false,
        started: false,
        left: 0,
        upcoming: 120,
        level: 'none',
      },
    ]);

    const most = await getHoursReport(ctx, admin, { balances: { sort: 'left', dir: 'desc' } });
    expect(most.balances.items.map(({ name }) => name)).toEqual([
      'Adiutor Tests',
      'Adiutor Tests C',
      'Adiutor Tests D',
    ]);
    const byName = await getHoursReport(ctx, admin, { balances: { sort: 'name', dir: 'asc' } });
    expect(byName.balances.items.map(({ name }) => name)).toEqual([
      'Adiutor Tests',
      'Adiutor Tests C',
      'Adiutor Tests D',
    ]);
  });

  it('marks a balance below the low limit as low', async () => {
    const company = await createCompany(db);
    const companyRequest = await storeRequest(db, company.id);
    await storeBundle(db, company.id, { minutes: 600, startsOn: '2026-11-01' });
    await storeTime(db, companyRequest.id, (await staffActor(db, 'support')).id, {
      workedOn: '2026-11-20',
      minutes: 540,
    });

    const report = await getHoursReport(ctx, await staffActor(db, 'manager'));
    expect(report.balances.items).toEqual([expect.objectContaining({ left: 60, level: 'low' })]);
  });

  it('gives an empty report without any time or bundle', async () => {
    const report = await getHoursReport(ctx, await staffActor(db, 'support'));

    expect(report.months.every(({ reserved, logged }) => reserved === 0 && logged === 0)).toBe(
      true,
    );
    expect(report.companies).toMatchObject({ items: [], total: 0 });
    expect(report.balances).toMatchObject({ items: [], total: 0 });
    expect(report.internal).toBeNull();
  });

  it('lets the staff who keep reserved hours download its files', async () => {
    const support = await getHoursReport(ctx, await staffActor(db, 'support'));
    const finance = await getHoursReport(ctx, await staffActor(db, 'finance'));

    expect(support.mayExport).toBe(false);
    expect(finance.mayExport).toBe(true);
  });

  it('is not found while logging time is off', async () => {
    await saveSettings(db, { 'hours.enabled': false });

    await expect(getHoursReport(ctx, await staffActor(db, 'platform_admin'))).rejects.toMatchObject(
      { code: 'not_found' },
    );
  });

  it("refuses a company's Admin, who reads only their own company's hours", async () => {
    const company = await createCompany(db);
    await storeBundle(db, company.id);

    await expect(
      getHoursReport(ctx, await memberActor(db, company.id, 'admin')),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('showsHoursReport', () => {
  it('shows the Hours tab to the staff while logging time is on', async () => {
    const support = await staffActor(db, 'support');
    const company = await createCompany(db);
    await storeBundle(db, company.id);

    expect(await showsHoursReport(ctx, support)).toBe(true);
    expect(await showsHoursReport(ctx, await memberActor(db, company.id, 'admin'))).toBe(false);

    await saveSettings(db, { 'hours.enabled': false });
    expect(await showsHoursReport(ctx, support)).toBe(false);
  });
});
