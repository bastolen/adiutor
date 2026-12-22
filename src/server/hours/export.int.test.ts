/**
 * @file Integration tests for what the hours report's CSV files hold
 * (decisions 0066 and 0068): every entry of time in the report's months or
 * one of them, internal requests included and removed time left out, with
 * the staff's details and whether the company sees each entry; and every
 * bundle, the removed ones too, with what's used, left and expired of each
 * (nothing yet for one that starts later). Only for the staff who keep reserved hours,
 * while logging time is on. Which roles may read them is in the
 * authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hoursBundle, user } from '@/db/schema';

import {
  createCompany,
  saveSettings,
  setupTestContext,
  staffActor,
  storeBundle,
  storeRequest,
  storeTime,
} from '../../../tests/integration/helpers';
import { exportBundles, exportTime } from './export';

const { ctx, db } = setupTestContext();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, { 'hours.enabled': true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('exportTime', () => {
  /**
   * A company's request and an internal one, with time in November and
   * December, removed time, and time from before the report's months. The
   * company's first bundle starts on 15 November, so it sees the time shown
   * to it in December, but not the time from before.
   *
   * @returns The company, the requests and who worked the time.
   */
  async function setUp() {
    const support = await staffActor(db, 'support');
    await db.update(user).set({ name: 'Sam Support' }).where(eq(user.id, support.id));
    const company = await createCompany(db);
    const companyRequest = await storeRequest(db, company.id, { title: 'The printer is broken' });
    const internalRequest = await storeRequest(db, null, { title: 'Renew the certificate' });
    await storeBundle(db, company.id, { startsOn: '2026-11-15' });
    await storeTime(db, companyRequest.id, support.id, {
      workedOn: '2026-12-02',
      minutes: 20,
      roundedMinutes: 30,
      rounding: 15,
      counts: false,
      shown: true,
      description: 'Walked through the settings.',
    });
    await storeTime(db, companyRequest.id, support.id, {
      workedOn: '2026-11-10',
      minutes: 60,
      description: '=HYPERLINK("adiutor.test")',
    });
    await storeTime(db, internalRequest.id, support.id, {
      workedOn: '2026-12-01',
      minutes: 45,
      counts: false,
    });
    await storeTime(db, companyRequest.id, support.id, {
      workedOn: '2026-12-03',
      removedAt: new Date(),
    });
    await storeTime(db, companyRequest.id, support.id, { workedOn: '2025-12-15' });
    return { company, companyRequest, internalRequest };
  }

  it('reads every entry of the 12 months, the oldest day first, with the staff details and whether the company sees it', async () => {
    const { company, companyRequest, internalRequest } = await setUp();
    const { rows, prefix, period } = await exportTime(ctx, await staffActor(db, 'finance'));

    expect(prefix).toBeTruthy();
    expect(period.month).toBeNull();
    expect(rows).toEqual([
      {
        day: '2026-11-10',
        company: { name: 'Adiutor Tests', slug: company.slug },
        requestNumber: companyRequest.number,
        requestTitle: 'The printer is broken',
        type: 'Bug',
        worker: 'Sam Support',
        typedMinutes: 60,
        minutes: 60,
        counts: true,
        // Worked before the company's first bundle started.
        seen: false,
        // Kept as written: the file makes it safe (`toCsv`).
        description: '=HYPERLINK("adiutor.test")',
        ofDeletedCompany: false,
      },
      {
        day: '2026-12-01',
        company: null,
        requestNumber: internalRequest.number,
        requestTitle: 'Renew the certificate',
        type: 'Bug',
        worker: 'Sam Support',
        typedMinutes: 45,
        minutes: 45,
        counts: false,
        // An internal request's time is never seen by a company.
        seen: false,
        description: 'Replaced the toner.',
        ofDeletedCompany: false,
      },
      {
        day: '2026-12-02',
        company: { name: 'Adiutor Tests', slug: company.slug },
        requestNumber: companyRequest.number,
        requestTitle: 'The printer is broken',
        type: 'Bug',
        worker: 'Sam Support',
        typedMinutes: 20,
        minutes: 30,
        counts: false,
        // Shown to the company, after its first bundle started.
        seen: true,
        description: 'Walked through the settings.',
        ofDeletedCompany: false,
      },
    ]);
  });

  it('narrows to one month of the report', async () => {
    await setUp();
    const { rows, period } = await exportTime(ctx, await staffActor(db, 'manager'), {
      month: '2026-11',
    });

    expect(period).toEqual({ month: '2026-11', from: '2026-11-01', until: '2026-12-01' });
    expect(rows.map(({ day }) => day)).toEqual(['2026-11-10']);
  });

  it('keeps the time of someone whose account is gone, without a name', async () => {
    const company = await createCompany(db);
    const companyRequest = await storeRequest(db, company.id);
    const support = await staffActor(db, 'support');
    await storeTime(db, companyRequest.id, support.id);
    await db.delete(user).where(eq(user.id, support.id));

    const { rows } = await exportTime(ctx, await staffActor(db, 'finance'));
    expect(rows).toEqual([expect.objectContaining({ worker: null })]);
  });

  it("refuses Support, who doesn't keep reserved hours", async () => {
    await expect(exportTime(ctx, await staffActor(db, 'support'))).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('is not found while logging time is off', async () => {
    await saveSettings(db, { 'hours.enabled': false });

    await expect(exportTime(ctx, await staffActor(db, 'finance'))).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('exportBundles', () => {
  it('reads every bundle by company and first day, the removed ones without their use', async () => {
    const support = await staffActor(db, 'support');
    const first = await createCompany(db, { name: 'Adiutor Tests B' });
    const second = await createCompany(db);
    const firstRequest = await storeRequest(db, first.id);
    await storeBundle(db, first.id, {
      minutes: 120,
      startsOn: '2026-06-01',
      endsOn: '2026-06-30',
      reference: 'ORD-1',
      note: 'The trial.',
    });
    await storeBundle(db, first.id, { minutes: 600, startsOn: '2026-11-01' });
    const removed = await storeBundle(db, first.id, { minutes: 6000, startsOn: '2026-10-01' });
    await db
      .update(hoursBundle)
      .set({ removedAt: new Date(), version: 2 })
      .where(eq(hoursBundle.id, removed));
    await storeBundle(db, second.id, { minutes: 60, startsOn: '2027-01-15' });
    await storeTime(db, firstRequest.id, support.id, { workedOn: '2026-06-10', minutes: 30 });
    await storeTime(db, firstRequest.id, support.id, { workedOn: '2026-11-20', minutes: 90 });

    const { rows, today } = await exportBundles(ctx, await staffActor(db, 'finance'));

    expect(today).toBe('2026-12-09');
    expect(rows).toEqual([
      {
        company: { name: 'Adiutor Tests', slug: second.slug },
        minutes: 60,
        startsOn: '2027-01-15',
        endsOn: null,
        reference: null,
        note: null,
        removed: false,
        state: 'upcoming',
        used: null,
        left: null,
        expired: null,
      },
      {
        company: { name: 'Adiutor Tests B', slug: first.slug },
        minutes: 120,
        startsOn: '2026-06-01',
        endsOn: '2026-06-30',
        reference: 'ORD-1',
        note: 'The trial.',
        removed: false,
        state: 'ended',
        used: 30,
        left: 0,
        expired: 90,
      },
      {
        company: { name: 'Adiutor Tests B', slug: first.slug },
        minutes: 6000,
        startsOn: '2026-10-01',
        endsOn: null,
        reference: null,
        note: null,
        removed: true,
        state: null,
        used: null,
        left: null,
        expired: null,
      },
      {
        company: { name: 'Adiutor Tests B', slug: first.slug },
        minutes: 600,
        startsOn: '2026-11-01',
        endsOn: null,
        reference: null,
        note: null,
        removed: false,
        state: 'current',
        used: 90,
        left: 510,
        expired: 0,
      },
    ]);
  });

  it('sorts the companies by name ignoring case', async () => {
    const upper = await createCompany(db, { name: 'Adiutor Tests B' });
    const lower = await createCompany(db, { name: 'adiutor Tests A' });
    await storeBundle(db, upper.id, { minutes: 60, startsOn: '2026-12-01' });
    await storeBundle(db, lower.id, { minutes: 60, startsOn: '2026-12-01' });

    const { rows } = await exportBundles(ctx, await staffActor(db, 'finance'));

    // Byte order would put every capital first.
    expect(rows.map(({ company }) => company.name)).toEqual(['adiutor Tests A', 'Adiutor Tests B']);
  });

  it("refuses Support, who doesn't keep reserved hours", async () => {
    await expect(exportBundles(ctx, await staffActor(db, 'support'))).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});
