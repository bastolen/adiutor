/**
 * @file Integration tests for SLA reports: met deadlines counted in the month
 * of their decision and missed ones in the month they passed, per month and
 * per type; narrowed to one type; the list a report's number links to,
 * which holds what it counts; and who may read which report (a company's for
 * whoever reads its SLA tab, every company's for the staff).
 */
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { request, requestDeadline, requestEntry } from '@/db/schema';

import {
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import { listRequests, raiseRequest, replyToRequest, updateRequestDetails } from '../requests';
import { setCompanySla } from './company-sla';
import { addSla } from './manage';
import { getSlaReport } from './report';

const { ctx, db } = setupTestContext();

/**
 * A company with an SLA whose Bug has a 4-hour response on all days, its
 * Client, a Support member of the staff, and another company's Client.
 *
 * @returns The company and the people.
 */
async function setUp() {
  const admin = await staffActor(db, 'platform_admin');
  const support = await staffActor(db, 'support');
  const company = await createCompany(db);
  const client = await memberActor(db, company.id, 'client');
  const other = await createCompany(db);
  const outsider = await memberActor(db, other.id, 'client');
  const { id: sla } = await addSla(ctx, admin, {
    name: 'Standard',
    times: [
      {
        type: 'bug',
        counting: 'all_days',
        responseHours: '4',
        responseMinutes: '',
        resolutionHours: '',
        resolutionMinutes: '',
      },
    ],
  });
  await setCompanySla(ctx, admin, { company: company.id, sla });
  return { company, client, support, other, outsider };
}

/**
 * Raises a bug as raised that many hours ago, with its deadlines worked out then.
 *
 * @param companyId - The company.
 * @param client - Who raises it.
 * @param hoursAgo - How long ago.
 * @returns The request's ID.
 */
async function raiseEarlier(
  companyId: string,
  client: Awaited<ReturnType<typeof memberActor>>,
  hoursAgo: number,
): Promise<string> {
  const { id } = await raiseRequest(ctx, client, {
    companyId,
    title: 'The printer is broken',
    description: 'It prints blank pages.',
    type: 'bug',
  });
  const back = sql`make_interval(hours => ${hoursAgo})`;
  await db
    .update(request)
    .set({ createdAt: sql`${request.createdAt} - ${back}` })
    .where(eq(request.id, id));
  await db
    .update(requestEntry)
    .set({ createdAt: sql`${requestEntry.createdAt} - ${back}` })
    .where(eq(requestEntry.requestId, id));
  await db
    .update(requestDeadline)
    .set({
      appliesFrom: sql`${requestDeadline.appliesFrom} - ${back}`,
      dueAt: sql`${requestDeadline.dueAt} - ${back}`,
      soonAt: sql`${requestDeadline.soonAt} - ${back}`,
    })
    .where(eq(requestDeadline.requestId, id));
  return id;
}

describe('an SLA report', () => {
  it('counts a met response in its decision’s month and a missed one in the month it passed', async () => {
    const { company, client, support } = await setUp();
    const inTime = await raiseEarlier(company.id, client, 1);
    const late = await raiseEarlier(company.id, client, 6);
    await replyToRequest(ctx, support, { request: inTime, body: 'On it.' });
    await replyToRequest(ctx, support, { request: late, body: 'Sorry for the wait.' });
    // A third one runs past due without a reply: missed too, while it's still open.
    await raiseEarlier(company.id, client, 5);

    const report = await getSlaReport(ctx, support, { company: company.slug });

    expect(report.company).toMatchObject({ id: company.id });
    expect(report.months).toHaveLength(12);
    expect(report.months[0]?.month).toMatch(/^\d{4}-\d{2}$/);
    // Within the last six hours: this month, or the one before it just after a new month began.
    /**
     * A count over every month.
     *
     * @param kind - Which deadline.
     * @param result - Met or missed.
     * @returns The total.
     */
    const total = (kind: 'response' | 'resolution', result: 'met' | 'missed') =>
      report.months.reduce((sum, month) => sum + month[kind][result], 0);
    expect(total('response', 'met')).toBe(1);
    expect(total('response', 'missed')).toBe(2);
    expect(total('resolution', 'met') + total('resolution', 'missed')).toBe(0);
    expect(report.months[0]?.response.met).toBe(1);
    expect(report.types).toEqual([
      {
        key: 'bug',
        name: expect.any(String),
        response: { met: 1, missed: 2 },
        resolution: { met: 0, missed: 0 },
      },
    ]);
  });

  it('links each number to a list of exactly what it counts, for the company too', async () => {
    const { company, client, support } = await setUp();
    const inTime = await raiseEarlier(company.id, client, 1);
    const late = await raiseEarlier(company.id, client, 6);
    await replyToRequest(ctx, support, { request: inTime, body: 'On it.' });
    await replyToRequest(ctx, support, { request: late, body: 'Sorry for the wait.' });
    const report = await getSlaReport(ctx, client, { company: company.id });
    const missedIn = report.months.find(({ response }) => response.missed > 0)?.month;

    /**
     * The IDs of the requests a report link lists for the company's Client.
     *
     * @param options - The link's outcome and month.
     * @param options.outcome - The outcome.
     * @param options.month - The month, if any.
     * @returns The IDs.
     */
    const listed = async (options: { outcome: string; month?: string }) =>
      (
        await listRequests(ctx, client, { company: company.id, status: 'all', ...options })
      ).items.map(({ id }) => id);
    expect(await listed({ outcome: 'response-met' })).toEqual([inTime]);
    expect(await listed({ outcome: 'response-missed', month: missedIn })).toEqual([late]);
    expect(await listed({ outcome: 'resolution-met' })).toEqual([]);
    expect(await listed({ outcome: 'response-missed', month: '2020-01' })).toEqual([]);
  });

  it('counts a decided deadline under the type it had, and its link lists it there', async () => {
    const { company, client, support } = await setUp();
    const id = await raiseEarlier(company.id, client, 1);
    await replyToRequest(ctx, support, { request: id, body: 'On it.' });
    // The staff file it under another type once the response is met.
    await updateRequestDetails(ctx, support, {
      request: id,
      title: 'The printer is broken',
      type: 'support',
      priority: 'normal',
      was: { title: 'The printer is broken', type: 'bug', priority: 'normal' },
    });

    const report = await getSlaReport(ctx, support, { company: company.id });
    expect(report.types.map(({ key, response }) => [key, response.met])).toEqual([['bug', 1]]);
    const listed = await listRequests(ctx, support, {
      company: company.id,
      status: 'all',
      type: 'bug',
      outcome: 'response-met',
    });
    expect(listed.items.map((item) => item.id)).toEqual([id]);
  });

  it('keeps counting a miss after the request’s type changes to one without times', async () => {
    const { company, client, support } = await setUp();
    const id = await raiseEarlier(company.id, client, 5);
    await updateRequestDetails(ctx, support, {
      request: id,
      title: 'The printer is broken',
      type: 'support',
      priority: 'normal',
      was: { title: 'The printer is broken', type: 'bug', priority: 'normal' },
    });

    const report = await getSlaReport(ctx, support, { company: company.id });

    expect(report.types.map(({ key, response }) => [key, response.missed])).toEqual([['bug', 1]]);
  });

  it('lists nothing of another company for someone who follows a report link', async () => {
    const { company, client, support, outsider } = await setUp();
    const id = await raiseEarlier(company.id, client, 1);
    await replyToRequest(ctx, support, { request: id, body: 'On it.' });

    const listed = await listRequests(ctx, outsider, { status: 'all', outcome: 'response-met' });

    expect(listed.items.map((item) => item.id)).not.toContain(id);
    expect(listed.total).toBe(0);
  });

  it('narrows to one type', async () => {
    const { company, client, support } = await setUp();
    await raiseEarlier(company.id, client, 5);

    const report = await getSlaReport(ctx, support, { company: company.id, type: 'support' });

    expect(report.type).toBe('support');
    expect(report.months[0]).toMatchObject({ response: { met: 0, missed: 0 } });
    expect(report.types).toEqual([]);
  });

  it('is for whoever reads the company’s SLA tab, and every company’s for the staff', async () => {
    const { company, client, support, other, outsider } = await setUp();

    await expect(getSlaReport(ctx, client, { company: company.id })).resolves.toMatchObject({
      company: { id: company.id },
    });
    await expect(getSlaReport(ctx, support, {})).resolves.toMatchObject({ company: null });
    await expect(getSlaReport(ctx, outsider, { company: company.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    // A company without an SLA shows its people no tab, so no report either.
    await expect(getSlaReport(ctx, outsider, { company: other.id })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(getSlaReport(ctx, client, {})).rejects.toMatchObject({ code: 'forbidden' });
  });
});
