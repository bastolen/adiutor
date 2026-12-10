/**
 * @file Integration tests for what the staff and the company's Admins read
 * of a company's reserved hours (decisions 0068 and 0069): the balance from
 * the bundles that aren't removed and the counted time, each bundle's use
 * and versions, the counted time and the entries per day only for those who
 * change bundles, the hours reserved and the time per month, the company's
 * time list, what the Time card says is left, and who gets the Hours tab.
 * The company's Admins get the bundles without removed ones, notes or
 * changes, and only the time the company sees. Which roles may read them is
 * in the authorization matrix.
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
import { getCompanyAccess } from '../access';
import { changeBundle } from './bundles';
import {
  getCompanyHours,
  listCompanyTime,
  readCompanyBalance,
  showsCompanyHours,
} from './company-hours';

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
 * A company with the plan's example: 10 hours from 1 January to 31 March
 * 2026 and 20 hours from 1 February without a last day, 4 hours worked in
 * January and 8 in February. Besides, time that doesn't count, removed time,
 * time before the first bundle, time of another company, and a removed
 * bundle, none of which count.
 *
 * @returns The company, its bundles and who worked the time.
 */
async function setUp() {
  const support = await staffActor(db, 'support', 'support.hours@adiutor.test');
  const company = await createCompany(db);
  const another = await createCompany(db, { name: 'Adiutor Tests B' });
  const ownRequest = await storeRequest(db, company.id, { title: 'The printer is broken' });
  const theirRequest = await storeRequest(db, another.id);
  const first = await storeBundle(db, company.id, {
    minutes: 600,
    startsOn: '2026-01-01',
    endsOn: '2026-03-31',
    reference: 'INV-1',
  });
  const second = await storeBundle(db, company.id, { minutes: 1200, startsOn: '2026-02-01' });
  const removed = await storeBundle(db, company.id, { minutes: 6000, startsOn: '2026-01-01' });
  await db
    .update(hoursBundle)
    .set({ removedAt: new Date(), version: 2 })
    .where(eq(hoursBundle.id, removed));
  await storeTime(db, ownRequest.id, support.id, { workedOn: '2025-12-31', minutes: 300 });
  await storeTime(db, ownRequest.id, support.id, { workedOn: '2026-01-15', minutes: 240 });
  await storeTime(db, ownRequest.id, support.id, {
    workedOn: '2026-02-10',
    minutes: 470,
    roundedMinutes: 480,
    rounding: 15,
  });
  await storeTime(db, ownRequest.id, support.id, { workedOn: '2026-02-11', counts: false });
  await storeTime(db, ownRequest.id, support.id, {
    workedOn: '2026-02-12',
    removedAt: new Date(),
  });
  await storeTime(db, theirRequest.id, support.id, { workedOn: '2026-02-12' });
  return { support, company, another, ownRequest, first, second, removed };
}

describe('a company’s reserved hours', () => {
  it('work out the balance from the bundles and the counted time', async () => {
    const { company, first, second, removed } = await setUp();
    const finance = await staffActor(db, 'finance');

    const hours = await getCompanyHours(ctx, finance, { company: company.slug });

    expect(hours).toMatchObject({
      today: '2026-12-09',
      lowMinutes: 120,
      balance: { started: true, left: 1080, upcoming: 0, used: 720 },
      level: 'enough',
      mayManage: true,
    });
    expect(hours.bundles.map(({ id, use }) => ({ id, use }))).toEqual([
      {
        id: second,
        use: { id: second, state: 'current', used: 120, left: 1080, expired: 0 },
      },
      // The latest first day first, the one stored last first on the same day.
      { id: removed, use: null },
      { id: first, use: { id: first, state: 'ended', used: 600, left: 0, expired: 0 } },
    ]);
    // The counted time per day, for the bundle dialog: before the first bundle too.
    expect(hours.usage).toEqual([
      { day: '2025-12-31', minutes: 300 },
      { day: '2026-01-15', minutes: 240 },
      { day: '2026-02-10', minutes: 480 },
    ]);
  });

  it('give the counted time and the entries per day only to those who change bundles', async () => {
    const { company } = await setUp();
    const support = await staffActor(db, 'support');
    const finance = await staffActor(db, 'finance');

    expect(await getCompanyHours(ctx, support, { company: company.id })).toMatchObject({
      audience: 'staff',
      mayManage: false,
      usage: null,
      seenEntries: null,
    });
    // What the company would see: what counts or is shown, removed time left out.
    expect((await getCompanyHours(ctx, finance, { company: company.id })).seenEntries).toEqual([
      { day: '2025-12-31', entries: 1 },
      { day: '2026-01-15', entries: 1 },
      { day: '2026-02-10', entries: 1 },
    ]);
  });

  it('give the company’s Admins the bundles that count, without notes or changes', async () => {
    const { company, first, second } = await setUp();
    const admin = await memberActor(db, company.id, 'admin');
    const manager = await staffActor(db, 'manager');
    await changeBundle(ctx, manager, {
      company: company.id,
      bundle: second,
      version: 1,
      hours: '20',
      minutes: '',
      startsOn: '2026-02-01',
      endsOn: '',
      reference: 'INV-2',
      note: 'For the staff only.',
    });

    const hours = await getCompanyHours(ctx, admin, { company: company.id });

    expect(hours).toMatchObject({
      audience: 'company',
      balance: { left: 1080 },
      mayManage: false,
      usage: null,
      seenEntries: null,
    });
    expect(
      hours.bundles.map(({ id, reference, note, version }) => ({ id, reference, note, version })),
    ).toEqual([
      // How often a bundle changed is for the staff, like its changes.
      { id: second, reference: 'INV-2', note: null, version: null },
      { id: first, reference: 'INV-1', note: null, version: null },
    ]);
    hours.bundles.forEach((bundle) => expect(bundle).not.toHaveProperty('versions'));
  });

  it('list how a bundle changed, newest first, once it has', async () => {
    const { company, first, second } = await setUp();
    const manager = await staffActor(db, 'manager', 'manager.hours@adiutor.test');
    await changeBundle(ctx, manager, {
      company: company.id,
      bundle: second,
      version: 1,
      hours: '25',
      minutes: '',
      startsOn: '2026-02-01',
      endsOn: '',
      reference: '',
      note: 'Five more hours.',
    });

    const { bundles } = await getCompanyHours(ctx, manager, { company: company.id });

    const changed = bundles.find(({ id }) => id === second);
    expect(changed?.versions).toEqual([
      expect.objectContaining({
        version: 2,
        change: 'changed',
        minutes: 1500,
        note: 'Five more hours.',
        by: 'manager.hours',
        at: expect.any(Date),
      }),
      expect.objectContaining({ version: 1, change: 'added', minutes: 1200, by: null }),
    ]);
    expect(bundles.find(({ id }) => id === first)).not.toHaveProperty('versions');
  });

  it('are not found while logging time is off', async () => {
    const { company } = await setUp();
    const finance = await staffActor(db, 'finance');
    await saveSettings(db, { 'hours.enabled': false });

    await expect(getCompanyHours(ctx, finance, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(listCompanyTime(ctx, finance, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('say there is no balance before a bundle', async () => {
    const finance = await staffActor(db, 'finance');
    const company = await createCompany(db);

    expect(await getCompanyHours(ctx, finance, { company: company.id })).toMatchObject({
      balance: { started: false, left: 0, upcoming: 0 },
      level: 'none',
      bundles: [],
    });
  });
});

describe('the months on a company’s Hours tab', () => {
  /**
   * The months that have anything, without the empty ones.
   *
   * @param months - The months.
   * @returns The months with hours reserved or time.
   */
  const filled = <T extends { reserved: number; counted: number; notCounted: number | null }>(
    months: T[],
  ) => months.filter((row) => row.reserved > 0 || row.counted > 0 || (row.notCounted ?? 0) > 0);

  it('give the staff the hours reserved and the time of the 12 months, counted and not', async () => {
    const { company } = await setUp();
    const finance = await staffActor(db, 'finance');

    const { months } = await getCompanyHours(ctx, finance, { company: company.slug });

    // This month and the 11 before, this month first.
    expect(months.map(({ month }) => month)).toEqual([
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
    // Removed bundles and time, other companies' time and December 2025 count for nothing.
    expect(filled(months)).toEqual([
      { month: '2026-02', reserved: 1200, counted: 480, notCounted: 60 },
      { month: '2026-01', reserved: 600, counted: 240, notCounted: 0 },
    ]);
    expect(months[0]).toEqual({ month: '2026-12', reserved: 0, counted: 0, notCounted: 0 });
  });

  it('give the company’s Admins only the time that counts and it sees', async () => {
    const { company, ownRequest, support, first } = await setUp();
    const admin = await memberActor(db, company.id, 'admin');
    const finance = await staffActor(db, 'finance');
    // Its reserved hours start on 20 January, after the time of the 15th.
    await db.update(hoursBundle).set({ startsOn: '2026-01-20' }).where(eq(hoursBundle.id, first));
    await storeTime(db, ownRequest.id, support.id, {
      workedOn: '2026-02-13',
      minutes: 30,
      counts: false,
      shown: true,
    });

    const [theirs, staffs] = await Promise.all([
      getCompanyHours(ctx, admin, { company: company.id }),
      getCompanyHours(ctx, finance, { company: company.id }),
    ]);

    // Time that doesn't count stays out, also when it's shown to them.
    expect(filled(theirs.months)).toEqual([
      { month: '2026-02', reserved: 1200, counted: 480, notCounted: null },
      { month: '2026-01', reserved: 600, counted: 0, notCounted: null },
    ]);
    expect(filled(staffs.months)).toEqual([
      { month: '2026-02', reserved: 1200, counted: 480, notCounted: 90 },
      { month: '2026-01', reserved: 600, counted: 240, notCounted: 0 },
    ]);
  });
});

describe('the time on a company’s Hours tab', () => {
  it('lists its time latest first, without removed time or other companies’', async () => {
    const { company, ownRequest } = await setUp();
    const finance = await staffActor(db, 'finance');

    const { time, prefix } = await listCompanyTime(ctx, finance, { company: company.id });

    expect(prefix).toEqual(expect.any(String));
    expect(time.total).toBe(4);
    expect(time.items.map(({ day, counts, minutes }) => [day, counts, minutes])).toEqual([
      ['2026-02-11', false, 60],
      ['2026-02-10', true, 480],
      ['2026-01-15', true, 240],
      ['2025-12-31', true, 300],
    ]);
    expect(time.items[1]).toEqual({
      id: expect.any(String),
      day: '2026-02-10',
      requestNumber: ownRequest.number,
      requestTitle: 'The printer is broken',
      worker: 'support.hours',
      minutes: 480,
      typedMinutes: 470,
      counts: true,
      shown: false,
      description: 'Replaced the toner.',
    });
  });

  it('gives the company’s Admins only the time it sees, from its first bundle on', async () => {
    const { company, ownRequest, support } = await setUp();
    const admin = await memberActor(db, company.id, 'admin');
    await storeTime(db, ownRequest.id, support.id, {
      workedOn: '2026-02-13',
      minutes: 7,
      rounding: 15,
      roundedMinutes: 15,
      counts: false,
      shown: true,
    });

    const { time } = await listCompanyTime(ctx, admin, { company: company.id });

    expect(
      time.items.map(({ day, minutes, typedMinutes, counts, shown }) => ({
        day,
        minutes,
        typedMinutes,
        counts,
        shown,
      })),
    ).toEqual([
      // Shown although it doesn't count: as typed, with "shown" kept for the staff.
      { day: '2026-02-13', minutes: 7, typedMinutes: null, counts: false, shown: false },
      { day: '2026-02-10', minutes: 480, typedMinutes: null, counts: true, shown: false },
      { day: '2026-01-15', minutes: 240, typedMinutes: null, counts: true, shown: false },
    ]);
    expect(time.total).toBe(3);
  });

  it('is for nobody else at the company, and for its Admins only once it has a bundle', async () => {
    const company = await createCompany(db);
    const admin = await memberActor(db, company.id, 'admin');
    const client = await memberActor(db, company.id, 'client');

    await expect(getCompanyHours(ctx, admin, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(listCompanyTime(ctx, admin, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    await storeBundle(db, company.id, { minutes: 60, startsOn: '2026-12-01' });
    expect(await getCompanyHours(ctx, admin, { company: company.id })).toMatchObject({
      audience: 'company',
    });
    await expect(getCompanyHours(ctx, client, { company: company.id })).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('sorts and pages', async () => {
    const { company } = await setUp();
    const finance = await staffActor(db, 'finance');

    const { time } = await listCompanyTime(
      ctx,
      finance,
      { company: company.id },
      { dir: 'asc', size: 25, page: 1 },
    );

    expect(time.items.map(({ day }) => day)).toEqual([
      '2025-12-31',
      '2026-01-15',
      '2026-02-10',
      '2026-02-11',
    ]);
  });
});

describe('what the Time card says is left', () => {
  it('is the balance and its level', async () => {
    const { company } = await setUp();

    expect(await readCompanyBalance(db, company.id)).toEqual({ left: 1080, level: 'enough' });

    await saveSettings(db, { 'hours.low_minutes': 1200 });
    expect(await readCompanyBalance(db, company.id)).toMatchObject({ level: 'low' });
  });

  it('counts time over as used up', async () => {
    const support = await staffActor(db, 'support');
    const company = await createCompany(db);
    const raised = await storeRequest(db, company.id);
    await storeBundle(db, company.id, { minutes: 60, startsOn: '2026-12-01' });
    await storeBundle(db, company.id, { minutes: 600, startsOn: '2027-01-01' });
    await storeTime(db, raised.id, support.id, { workedOn: '2026-12-02', minutes: 90 });

    expect(await readCompanyBalance(db, company.id)).toEqual({ left: -30, level: 'usedUp' });
  });

  it('is nothing before a bundle or while logging time is off', async () => {
    const { company } = await setUp();
    const without = await createCompany(db, { name: 'Adiutor Tests C' });

    expect(await readCompanyBalance(db, without.id)).toBeNull();
    await saveSettings(db, { 'hours.enabled': false });
    expect(await readCompanyBalance(db, company.id)).toBeNull();
  });
});

describe('the Hours tab', () => {
  it('shows to the staff while logging time is on, and to the company’s Admins once it has a bundle', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const admin = await memberActor(db, company.id, 'admin');
    const client = await memberActor(db, company.id, 'client');
    /**
     * Whether the tab shows to someone.
     *
     * @param actor - Who.
     * @returns Whether it shows.
     */
    const shows = async (actor: typeof support) =>
      showsCompanyHours(ctx, await getCompanyAccess(db, actor, company.id));

    expect(await shows(support)).toBe(true);
    expect(await shows(admin)).toBe(false);

    const bundle = await storeBundle(db, company.id, { minutes: 60, startsOn: '2027-01-01' });
    expect(await shows(admin)).toBe(true);
    expect(await shows(client)).toBe(false);

    await db.update(hoursBundle).set({ removedAt: new Date() }).where(eq(hoursBundle.id, bundle));
    expect(await shows(admin)).toBe(false);

    await saveSettings(db, { 'hours.enabled': false });
    expect(await shows(support)).toBe(false);
  });
});
