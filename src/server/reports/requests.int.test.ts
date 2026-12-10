/**
 * @file Integration tests for the Requests report on Reports: the requests
 * raised, solved, cancelled and reopened per month in the default time zone,
 * the requests open at each month's end (also from before the report's
 * months), a change between done and cancelled counting for neither, the
 * totals by type and by company for the 12 months or one of them, the
 * internal requests apart, the Company and Type filters, the companies'
 * sort and pages, and who gets the report. Which roles may read it is in the
 * authorization matrix.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Database } from '@/db';
import { requestEntry } from '@/db/schema';
import { NO_TIMES, type RequestTimes } from '@/lib/reports';
import { INTERNAL_CHOICE, type RequestStatus } from '@/lib/requests';

import {
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
  storeRequest,
} from '../../../tests/integration/helpers';
import { ServiceError } from '../errors';
import { getRequestsReport } from './requests';

const { ctx, db } = setupTestContext();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, { 'staff.default_time_zone': 'Europe/Amsterdam' });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Stores a change of a request's status, as the services write it.
 *
 * @param database - Test database.
 * @param requestId - The request.
 * @param from - The status it had.
 * @param to - The status it got.
 * @param at - When.
 */
async function storeStatus(
  database: Database,
  requestId: string,
  from: RequestStatus,
  to: RequestStatus,
  at: string,
): Promise<void> {
  await database.insert(requestEntry).values({
    requestId,
    kind: 'status',
    authorSide: 'staff',
    fromValue: from,
    toValue: to,
    createdAt: new Date(at),
  });
}

/**
 * Stores a reply to a request, as written at a moment.
 *
 * @param database - The test database.
 * @param requestId - The request.
 * @param side - Who wrote it.
 * @param at - When, as an ISO date.
 */
async function storeReply(
  database: Database,
  requestId: string,
  side: 'company' | 'staff',
  at: string,
): Promise<void> {
  await database.insert(requestEntry).values({
    requestId,
    kind: 'comment',
    authorSide: side,
    body: 'On it.',
    createdAt: new Date(at),
  });
}

/**
 * Two companies and an internal request, with requests from before the
 * report's months (January to December 2026) and in them:
 *
 * - Adiutor Tests: a bug raised and done before the report, reopened and done
 *   again in February; a support request raised before the report, still
 *   open when it started, cancelled in March.
 * - Adiutor Tests B: a bug raised at 23:30 on 30 November in UTC, which is
 *   1 December in Amsterdam, done on 2 December and cancelled the day after
 *   (which counts for neither); a new feature raised in October, still open.
 * - An internal bug raised in June, moved on but still open.
 *
 * @returns The companies.
 */
async function setUp() {
  const first = await createCompany(db);
  const second = await createCompany(db, { name: 'Adiutor Tests B' });
  const reopened = await storeRequest(db, first.id, {
    createdAt: new Date('2025-11-10T09:00:00Z'),
    status: 'done',
  });
  await storeStatus(db, reopened.id, 'open', 'done', '2025-12-01T10:00:00Z');
  await storeStatus(db, reopened.id, 'done', 'open', '2026-02-03T10:00:00Z');
  await storeStatus(db, reopened.id, 'open', 'done', '2026-02-20T10:00:00Z');
  const cancelled = await storeRequest(db, first.id, {
    type: 'support',
    createdAt: new Date('2025-12-15T09:00:00Z'),
    status: 'cancelled',
  });
  await storeStatus(db, cancelled.id, 'open', 'cancelled', '2026-03-05T10:00:00Z');
  const lateNight = await storeRequest(db, second.id, {
    createdAt: new Date('2026-11-30T23:30:00Z'),
    status: 'cancelled',
  });
  await storeStatus(db, lateNight.id, 'open', 'done', '2026-12-02T10:00:00Z');
  await storeStatus(db, lateNight.id, 'done', 'cancelled', '2026-12-03T10:00:00Z');
  await storeRequest(db, second.id, {
    type: 'new_feature',
    createdAt: new Date('2026-10-01T09:00:00Z'),
  });
  const internal = await storeRequest(db, null, {
    createdAt: new Date('2026-06-10T09:00:00Z'),
    status: 'in_progress',
  });
  await storeStatus(db, internal.id, 'open', 'in_progress', '2026-06-11T10:00:00Z');
  return { first, second };
}

/**
 * Counts without the month, for short expectations.
 *
 * @param raised - Requests raised.
 * @param solved - Requests solved.
 * @param cancelled - Requests cancelled.
 * @param reopened - Requests reopened.
 * @param openAtEnd - Requests open at the end.
 * @param times - The response and solution times, none by default.
 * @returns The counts.
 */
const totals = (
  raised: number,
  solved: number,
  cancelled: number,
  reopened: number,
  openAtEnd: number,
  times: Partial<RequestTimes> = {},
) => ({ raised, solved, cancelled, reopened, openAtEnd, ...NO_TIMES, ...times });

/** The late-night request's first change to Done: 34 h 30 min after it was raised. */
const LATE_NIGHT_SOLUTION = { solution: 34 * 60 + 30 };

describe('getRequestsReport', () => {
  it('counts each month in the default time zone, this month first', async () => {
    await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    expect(report.timeZone).toBe('Europe/Amsterdam');
    expect(report.months.map(({ month, ...counts }) => [month, counts])).toEqual([
      ['2026-12', totals(1, 1, 0, 0, 2, LATE_NIGHT_SOLUTION)],
      ['2026-11', totals(0, 0, 0, 0, 2)],
      ['2026-10', totals(1, 0, 0, 0, 2)],
      ['2026-09', totals(0, 0, 0, 0, 1)],
      ['2026-08', totals(0, 0, 0, 0, 1)],
      ['2026-07', totals(0, 0, 0, 0, 1)],
      ['2026-06', totals(1, 0, 0, 0, 1)],
      ['2026-05', totals(0, 0, 0, 0, 0)],
      ['2026-04', totals(0, 0, 0, 0, 0)],
      ['2026-03', totals(0, 0, 1, 0, 0)],
      ['2026-02', totals(0, 1, 0, 1, 1)],
      ['2026-01', totals(0, 0, 0, 0, 1)],
    ]);
  });

  it('keeps open at the end = open before + raised + reopened − solved − cancelled', async () => {
    await setUp();
    const { months } = await getRequestsReport(ctx, await staffActor(db, 'support'));

    // The request open when the report's months began: the support request.
    let before = 1;
    months.toReversed().forEach((row) => {
      expect(row.openAtEnd).toBe(before + row.raised + row.reopened - row.solved - row.cancelled);
      before = row.openAtEnd;
    });
  });

  it('adds up each type and each company over the 12 months, the internal requests apart', async () => {
    const { first, second } = await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    expect(report.period).toMatchObject({ month: null });
    expect(report.types).toEqual([
      // The reopened request's first change to Done was before the report's months.
      { key: 'bug', name: 'Bug', ...totals(2, 2, 0, 1, 1, LATE_NIGHT_SOLUTION) },
      { key: 'support', name: 'Support', ...totals(0, 0, 1, 0, 0) },
      { key: 'new_feature', name: 'New feature', ...totals(1, 0, 0, 0, 1) },
    ]);
    expect(report.companies?.items).toEqual([
      {
        id: first.id,
        name: 'Adiutor Tests',
        slug: first.slug,
        deactivated: false,
        ...totals(0, 1, 1, 1, 0),
      },
      {
        id: second.id,
        name: 'Adiutor Tests B',
        slug: second.slug,
        deactivated: false,
        ...totals(2, 1, 0, 0, 1, LATE_NIGHT_SOLUTION),
      },
    ]);
    expect(report.internal).toEqual(totals(1, 0, 0, 0, 1));
  });

  it('narrows the totals to one month, with the requests open at its end', async () => {
    await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      month: '2026-02',
    });

    expect(report.period).toMatchObject({ month: '2026-02' });
    expect(report.months).toHaveLength(12);
    expect(report.types).toEqual([
      { key: 'bug', name: 'Bug', ...totals(0, 1, 0, 1, 0) },
      { key: 'support', name: 'Support', ...totals(0, 0, 0, 0, 1) },
    ]);
    expect(report.companies?.items.map(({ name, ...rest }) => [name, rest.openAtEnd])).toEqual([
      ['Adiutor Tests', 1],
    ]);
    expect(report.internal).toBeNull();
  });

  it('counts a month that isn’t one of the report’s as none', async () => {
    await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      month: '2025-12',
    });

    expect(report.period.month).toBeNull();
  });

  it('narrows the report to one company, without the companies and the internal requests', async () => {
    const { second } = await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      company: second.slug,
    });

    expect(report.scope).toEqual({
      company: { id: second.id, name: 'Adiutor Tests B', slug: second.slug },
    });
    expect(report.months[0]).toEqual({
      month: '2026-12',
      ...totals(1, 1, 0, 0, 1, LATE_NIGHT_SOLUTION),
    });
    expect(report.months[2]).toEqual({ month: '2026-10', ...totals(1, 0, 0, 0, 1) });
    expect(report.companies).toBeNull();
    expect(report.internal).toBeNull();
  });

  it('narrows the report to the internal requests', async () => {
    await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      company: INTERNAL_CHOICE,
    });

    expect(report.scope).toEqual({ internal: true });
    expect(report.months.find(({ month }) => month === '2026-06')).toEqual({
      month: '2026-06',
      ...totals(1, 0, 0, 0, 1),
    });
    expect(report.months[0]?.openAtEnd).toBe(1);
    expect(report.types).toEqual([{ key: 'bug', name: 'Bug', ...totals(1, 0, 0, 0, 1) }]);
    expect(report.companies).toBeNull();
    expect(report.internal).toEqual(totals(1, 0, 0, 0, 1));
  });

  it('narrows the report to one type, also the requests open before its months', async () => {
    await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      type: 'support',
    });

    expect(report.type).toBe('support');
    expect(report.months.at(-1)).toEqual({ month: '2026-01', ...totals(0, 0, 0, 0, 1) });
    expect(report.months.find(({ month }) => month === '2026-03')?.cancelled).toBe(1);
    expect(report.months[0]?.openAtEnd).toBe(0);
    expect(report.types.map(({ key }) => key)).toEqual(['support']);
    expect(report.internal).toBeNull();
  });

  it('counts nothing for a type no request type has', async () => {
    await setUp();
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      type: 'no-such-type',
    });

    expect(report.months.every(({ raised, openAtEnd }) => raised === 0 && openAtEnd === 0)).toBe(
      true,
    );
    expect(report.types).toEqual([]);
    expect(report.companies?.total).toBe(0);
  });

  it('sorts the companies by name, Z to A when asked, and marks a deactivated one', async () => {
    await setUp();
    const third = await createCompany(db, { name: 'Adiutor Tests C', deactivated: true });
    await storeRequest(db, third.id, { createdAt: new Date('2026-12-01T09:00:00Z') });
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      companies: { dir: 'desc' },
    });

    expect(report.companies?.items.map(({ name, deactivated }) => [name, deactivated])).toEqual([
      ['Adiutor Tests C', true],
      ['Adiutor Tests B', false],
      ['Adiutor Tests', false],
    ]);
    expect(report.companies).toMatchObject({ total: 3, page: 1, size: 25 });
  });

  it('sorts the companies by name whatever their case, and pages them', async () => {
    await setUp();
    const names = [
      'adiutor tests a',
      ...Array.from({ length: 23 }, (_, index) => {
        const number = String(index + 1).padStart(2, '0');
        return `Adiutor Tests Paging ${number}`;
      }),
    ];
    await Promise.all(
      names.map(async (name) => {
        const created = await createCompany(db, { name });
        await storeRequest(db, created.id, { createdAt: new Date('2026-12-01T09:00:00Z') });
      }),
    );
    const support = await staffActor(db, 'support');
    const first = await getRequestsReport(ctx, support);
    const second = await getRequestsReport(ctx, support, { companies: { page: 2 } });
    const past = await getRequestsReport(ctx, support, { companies: { page: 5 } });

    expect(first.companies).toMatchObject({ total: 26, page: 1, size: 25 });
    expect(first.companies?.items.slice(0, 4).map(({ name }) => name)).toEqual([
      'Adiutor Tests',
      'adiutor tests a',
      'Adiutor Tests B',
      'Adiutor Tests Paging 01',
    ]);
    expect(second.companies?.items.map(({ name }) => name)).toEqual(['Adiutor Tests Paging 23']);
    expect(past.companies).toMatchObject({ page: 2 });
    // The internal requests aren't a company: they stay on every page.
    expect(second.internal).toEqual(totals(1, 0, 0, 0, 1));
  });

  it('counts a change of status in its month in the default time zone', async () => {
    const company = await createCompany(db);
    const solved = await storeRequest(db, company.id, {
      createdAt: new Date('2026-09-15T09:00:00Z'),
      status: 'done',
    });
    // 23:30 on 31 October in UTC is half past midnight on 1 November in Amsterdam.
    await storeStatus(db, solved.id, 'open', 'done', '2026-10-31T23:30:00Z');
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'), {
      company: company.slug,
    });

    expect(report.months.slice(1, 4).map(({ month, ...counts }) => [month, counts])).toEqual([
      // Solved 46 days and 14 h 30 min after it was raised.
      ['2026-11', totals(0, 1, 0, 0, 0, { solution: 46 * 24 * 60 + 14 * 60 + 30 })],
      ['2026-10', totals(0, 0, 0, 0, 1)],
      ['2026-09', totals(1, 0, 0, 0, 1)],
    ]);
  });

  it('refuses a company that doesn’t exist', async () => {
    await expect(
      getRequestsReport(ctx, await staffActor(db, 'support'), { company: 'no-such-company' }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is for the staff with reports:view only', async () => {
    const { first } = await setUp();
    const admin = await memberActor(db, first.id, 'admin');

    await expect(getRequestsReport(ctx, admin)).rejects.toBeInstanceOf(ServiceError);
    await expect(getRequestsReport(ctx, admin)).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('getRequestsReport, response and solution times', () => {
  it('takes the median of the first staff replies, only to requests the company’s side raised', async () => {
    const company = await createCompany(db);
    const replies: [string, string][] = [
      ['2026-11-02T09:00:00Z', '2026-11-02T10:00:00Z'],
      ['2026-11-03T09:00:00Z', '2026-11-03T11:00:00Z'],
      ['2026-11-04T09:00:00Z', '2026-11-04T14:00:00Z'],
    ];
    await Promise.all(
      replies.map(async ([raisedAt, repliedAt], index) => {
        const raised = await storeRequest(db, company.id, { createdAt: new Date(raisedAt) });
        // The company's own replies, and the staff's later ones, aren't a first response.
        await storeReply(db, raised.id, 'company', raisedAt.replace('09:00', '09:30'));
        await storeReply(db, raised.id, 'staff', repliedAt);
        await storeReply(db, raised.id, 'staff', `2026-11-2${index}T09:00:00Z`);
      }),
    );
    // A request the staff raised themselves, not for someone at the company, has nobody to answer.
    const theirs = await storeRequest(db, company.id, {
      createdAt: new Date('2026-11-05T09:00:00Z'),
      createdBySide: 'staff',
    });
    await storeReply(db, theirs.id, 'staff', '2026-11-05T09:01:00Z');
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    // 1 h, 2 h and 5 h: the median is 2 h.
    expect(report.months.find(({ month }) => month === '2026-11')).toMatchObject({
      firstResponse: 120,
      solution: null,
    });
    expect(report.types).toEqual([
      expect.objectContaining({ key: 'bug', firstResponse: 120, solution: null }),
    ]);
    expect(report.companies?.items).toEqual([
      expect.objectContaining({ id: company.id, firstResponse: 120 }),
    ]);
  });

  it('takes the middle of the two middle times when there’s an even number', async () => {
    const company = await createCompany(db);
    const first = await storeRequest(db, company.id, {
      createdAt: new Date('2026-12-01T09:00:00Z'),
    });
    await storeReply(db, first.id, 'staff', '2026-12-01T10:00:00Z');
    const second = await storeRequest(db, company.id, {
      createdAt: new Date('2026-12-01T09:00:00Z'),
    });
    await storeReply(db, second.id, 'staff', '2026-12-01T11:00:00Z');
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    expect(report.months[0]).toMatchObject({ month: '2026-12', firstResponse: 90 });
  });

  it('counts a first response in the month of the reply, in the default time zone', async () => {
    const company = await createCompany(db);
    const raised = await storeRequest(db, company.id, {
      createdAt: new Date('2026-10-31T22:00:00Z'),
    });
    // Half past midnight on 1 November in Amsterdam.
    await storeReply(db, raised.id, 'staff', '2026-10-31T23:30:00Z');
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    expect(report.months.find(({ month }) => month === '2026-11')?.firstResponse).toBe(90);
    expect(report.months.find(({ month }) => month === '2026-10')?.firstResponse).toBeNull();
  });

  it('takes the median of the first solutions, a reopened request’s first one only', async () => {
    const company = await createCompany(db);
    const quick = await storeRequest(db, company.id, {
      createdAt: new Date('2026-10-05T09:00:00Z'),
      status: 'done',
    });
    await storeStatus(db, quick.id, 'open', 'done', '2026-10-05T12:00:00Z');
    await storeStatus(db, quick.id, 'done', 'open', '2026-10-06T09:00:00Z');
    await storeStatus(db, quick.id, 'open', 'done', '2026-10-20T09:00:00Z');
    const slow = await storeRequest(db, company.id, {
      createdAt: new Date('2026-10-05T09:00:00Z'),
      status: 'done',
    });
    await storeStatus(db, slow.id, 'open', 'done', '2026-10-06T09:00:00Z');
    // A cancelled request is never solved.
    const cancelled = await storeRequest(db, company.id, {
      createdAt: new Date('2026-10-05T09:00:00Z'),
      status: 'cancelled',
    });
    await storeStatus(db, cancelled.id, 'open', 'cancelled', '2026-10-05T10:00:00Z');
    // Nor is one moved from Cancelled to Done: it isn't counted as solved either.
    const moved = await storeRequest(db, company.id, {
      createdAt: new Date('2026-10-01T09:00:00Z'),
      status: 'done',
    });
    await storeStatus(db, moved.id, 'open', 'cancelled', '2026-10-02T09:00:00Z');
    await storeStatus(db, moved.id, 'cancelled', 'done', '2026-10-25T09:00:00Z');
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    // 3 h and 24 h: the median is 13 h 30 min.
    expect(report.months.find(({ month }) => month === '2026-10')).toMatchObject({
      firstResponse: null,
      solution: 13 * 60 + 30,
    });
  });

  it('narrows the times to the type, the company and the month the report is narrowed to', async () => {
    const company = await createCompany(db);
    const other = await createCompany(db, { name: 'Adiutor Tests B' });
    const october = await storeRequest(db, company.id, {
      createdAt: new Date('2026-10-05T09:00:00Z'),
    });
    await storeReply(db, october.id, 'staff', '2026-10-05T10:00:00Z');
    const november = await storeRequest(db, company.id, {
      type: 'support',
      createdAt: new Date('2026-11-05T09:00:00Z'),
    });
    await storeReply(db, november.id, 'staff', '2026-11-05T13:00:00Z');
    const elsewhere = await storeRequest(db, other.id, {
      createdAt: new Date('2026-11-05T09:00:00Z'),
    });
    await storeReply(db, elsewhere.id, 'staff', '2026-11-05T09:30:00Z');
    const support = await staffActor(db, 'support');

    const inNovember = await getRequestsReport(ctx, support, { month: '2026-11' });
    expect(inNovember.types.map(({ key, firstResponse }) => [key, firstResponse])).toEqual([
      ['bug', 30],
      ['support', 240],
    ]);
    expect(
      inNovember.companies?.items.map(({ name, firstResponse }) => [name, firstResponse]),
    ).toEqual([
      ['Adiutor Tests', 240],
      ['Adiutor Tests B', 30],
    ]);

    const ofCompany = await getRequestsReport(ctx, support, { company: company.slug });
    expect(ofCompany.types.map(({ key, firstResponse }) => [key, firstResponse])).toEqual([
      ['bug', 60],
      ['support', 240],
    ]);
    expect(ofCompany.months.find(({ month }) => month === '2026-11')?.firstResponse).toBe(240);

    const ofType = await getRequestsReport(ctx, support, { type: 'bug' });
    expect(ofType.months.find(({ month }) => month === '2026-11')?.firstResponse).toBe(30);
  });

  it('gives the internal requests a solution but never a first response', async () => {
    const internal = await storeRequest(db, null, {
      createdAt: new Date('2026-11-10T09:00:00Z'),
      status: 'done',
    });
    await storeReply(db, internal.id, 'staff', '2026-11-10T09:10:00Z');
    await storeStatus(db, internal.id, 'open', 'done', '2026-11-10T11:00:00Z');
    const report = await getRequestsReport(ctx, await staffActor(db, 'support'));

    expect(report.internal).toEqual(totals(1, 1, 0, 0, 0, { solution: 120 }));
    expect(report.months.find(({ month }) => month === '2026-11')).toMatchObject({
      firstResponse: null,
      solution: 120,
    });
  });
});
