/**
 * @file Integration tests for working out a request's SLA deadlines in its
 * changes: raised with its company's SLA, the staff's first reply meeting
 * the response, waiting for the company standing the clock still, Done
 * meeting the resolution, a new type without times, a company without an
 * SLA, and a request the staff raised themselves.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { requestDeadline } from '@/db/schema';

import {
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import { addSla, setCompanySla } from '../slas';
import updateRequestDetails from './details';
import raiseRequest from './raise';
import replyToRequest from './reply';
import changeRequestStatus from './status';

const { ctx, db } = setupTestContext();

/**
 * A company with an SLA whose Bug has a 4-hour response and an 8-hour
 * resolution on all days, its Client, and a Support member of the staff.
 *
 * @param options - What differs.
 * @param options.withSla - Whether the company gets the SLA.
 * @returns The company, the people and the SLA.
 */
async function setUp({ withSla = true } = {}) {
  const admin = await staffActor(db, 'platform_admin');
  const support = await staffActor(db, 'support');
  const company = await createCompany(db);
  const client = await memberActor(db, company.id, 'client');
  const { id: sla } = await addSla(ctx, admin, {
    name: 'Standard',
    times: [
      {
        type: 'bug',
        counting: 'all_days',
        responseHours: '4',
        responseMinutes: '',
        resolutionHours: '8',
        resolutionMinutes: '',
      },
    ],
  });
  if (withSla) {
    await setCompanySla(ctx, admin, { company: company.id, sla });
  }
  return { admin, support, company, client };
}

/**
 * A request's stored deadlines, by kind.
 *
 * @param requestId - The request.
 * @returns Each deadline.
 */
async function deadlinesOf(requestId: string) {
  const rows = await db
    .select()
    .from(requestDeadline)
    .where(eq(requestDeadline.requestId, requestId));
  return Object.fromEntries(rows.map((row) => [row.kind, row]));
}

/** A bug as the form sends it. */
const BUG = { title: 'The printer is broken', description: 'It prints blank pages.', type: 'bug' };

describe('a request’s deadlines', () => {
  it('start when it’s raised, from its company’s SLA', async () => {
    const { company, client } = await setUp();

    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });

    const { response, resolution } = await deadlinesOf(raised.id);
    expect(response).toMatchObject({ state: 'running', targetMinutes: 240, counting: 'all_days' });
    expect(resolution).toMatchObject({ state: 'running', targetMinutes: 480 });
    const responseDue = response?.dueAt?.getTime() ?? 0;
    const resolutionDue = resolution?.dueAt?.getTime() ?? 0;
    expect(resolutionDue - responseDue).toBe(4 * 60 * 60_000);
  });

  it('meet the response with the staff’s first reply, stand still while waiting, and meet the resolution with Done', async () => {
    const { company, client, support } = await setUp();
    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });

    await replyToRequest(ctx, support, { request: raised.id, body: 'We’re on it.' });
    expect((await deadlinesOf(raised.id)).response).toMatchObject({ state: 'met' });

    await changeRequestStatus(ctx, support, { request: raised.id, status: 'waiting' });
    expect((await deadlinesOf(raised.id)).resolution).toMatchObject({
      state: 'paused',
      dueAt: null,
    });

    await changeRequestStatus(ctx, support, { request: raised.id, status: 'done' });
    const { response, resolution } = await deadlinesOf(raised.id);
    expect(resolution).toMatchObject({ state: 'met' });
    // A decided deadline stays as it was.
    expect(response).toMatchObject({ state: 'met' });
  });

  it('go when a new type has no times in the SLA', async () => {
    const { company, client, support } = await setUp();
    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });

    await updateRequestDetails(ctx, support, {
      request: raised.id,
      title: BUG.title,
      type: 'support',
      priority: 'normal',
      was: { title: BUG.title, type: 'bug', priority: 'normal' },
    });

    expect(await deadlinesOf(raised.id)).toEqual({});
  });

  it('are none in a company without an SLA', async () => {
    const { company, client } = await setUp({ withSla: false });

    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });

    expect(await deadlinesOf(raised.id)).toEqual({});
  });

  it('have no response deadline on a request the staff raised themselves', async () => {
    const { company, support } = await setUp();

    const raised = await raiseRequest(ctx, support, { companyId: company.id, ...BUG });

    expect(Object.keys(await deadlinesOf(raised.id))).toEqual(['resolution']);
  });
});
