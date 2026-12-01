/**
 * @file Integration tests for working out a request's SLA deadlines in its
 * changes: raised with its company's SLA, the staff's first reply meeting
 * the response, waiting for the company standing the clock still, Done
 * meeting the resolution, a new type without times (which keeps a deadline
 * that passed already as missed), a company without an SLA, and a request
 * the staff raised themselves; how every reader sees
 * them, on the request's page and as labels in the list; and the staff's sort
 * by the next deadline, their Overdue filter and the count of overdue requests.
 */
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { request, requestDeadline, requestEntry } from '@/db/schema';

import {
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
} from '../../../tests/integration/helpers';
import { addSla, setCompanySla } from '../slas';
import { getRequest } from './detail';
import updateRequestDetails from './details';
import { countOverdueRequests, listRequests } from './list';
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

  it('stay missed once passed when a new type has no times, and go when they hadn’t passed', async () => {
    const { company, client, support } = await setUp();
    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });
    // Raised five hours ago: the 4-hour response has passed, the 8-hour resolution hasn't.
    const back = sql`interval '5 hours'`;
    await db
      .update(request)
      .set({ createdAt: sql`${request.createdAt} - ${back}` })
      .where(eq(request.id, raised.id));
    await db
      .update(requestEntry)
      .set({ createdAt: sql`${requestEntry.createdAt} - ${back}` })
      .where(eq(requestEntry.requestId, raised.id));
    await db
      .update(requestDeadline)
      .set({
        appliesFrom: sql`${requestDeadline.appliesFrom} - ${back}`,
        dueAt: sql`${requestDeadline.dueAt} - ${back}`,
        soonAt: sql`${requestDeadline.soonAt} - ${back}`,
      })
      .where(eq(requestDeadline.requestId, raised.id));

    await updateRequestDetails(ctx, support, {
      request: raised.id,
      title: BUG.title,
      type: 'support',
      priority: 'normal',
      was: { title: BUG.title, type: 'bug', priority: 'normal' },
    });

    const { response, resolution } = await deadlinesOf(raised.id);
    expect(resolution).toBeUndefined();
    expect(response).toMatchObject({ state: 'missed', typeKey: 'bug', dueAt: null });
    expect(response?.decidedAt).toBeInstanceOf(Date);
    expect(response?.passedAt).toBeInstanceOf(Date);
    // About an hour over its four, counted on all days.
    expect(response?.remainingSeconds).toBeLessThanOrEqual(-3590);
    expect(response?.remainingSeconds).toBeGreaterThan(-3700);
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

describe('how a request’s deadlines show', () => {
  it('gives every reader its SLA and how each deadline stands, on its page', async () => {
    const { company, client, support } = await setUp();
    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });
    await replyToRequest(ctx, support, { request: raised.id, body: 'We’re on it.' });

    const seen = await getRequest(ctx, client, raised.id);

    expect(seen.deadlines.slaName).toBe('Standard');
    expect(seen.deadlines.deadlines).toMatchObject([
      { kind: 'response', status: 'met', targetMinutes: 240, dueAt: null },
      { kind: 'resolution', status: 'on_track', targetMinutes: 480 },
    ]);
    expect(seen.deadlines.deadlines[1]?.dueAt).toBeInstanceOf(Date);
  });

  it('labels an overdue deadline in the list, for the company and the staff', async () => {
    const { company, client, support } = await setUp();
    const raised = await raiseRequest(ctx, client, { companyId: company.id, ...BUG });
    const hourAgo = new Date(Date.now() - 60 * 60_000);
    await db
      .update(requestDeadline)
      .set({ dueAt: hourAgo, soonAt: new Date(hourAgo.getTime() - 60_000) })
      .where(and(eq(requestDeadline.requestId, raised.id), eq(requestDeadline.kind, 'response')));

    for (const reader of [client, support]) {
      // eslint-disable-next-line no-await-in-loop -- Two readers, one after the other.
      const { items } = await listRequests(ctx, reader, { company: company.id });
      expect(items.find(({ id }) => id === raised.id)?.deadlineLabels).toEqual([
        { kind: 'response', status: 'overdue' },
      ]);
    }
  });
});

describe('the staff’s views of deadlines', () => {
  it('sort by the next deadline, filter by overdue ones and count them; a company user gets none of it', async () => {
    const { company, client, support } = await setUp();
    /**
     * Raises one of the company's requests.
     *
     * @param title - Its title.
     * @param type - Its type.
     * @returns The request.
     */
    const raise = (title: string, type = 'bug') =>
      raiseRequest(ctx, client, { companyId: company.id, ...BUG, title, type });
    const soon = await raise('Due in an hour');
    const late = await raise('An hour late');
    await raise('No deadlines', 'support');
    /**
     * Moves a request's response deadline.
     *
     * @param id - The request.
     * @param minutes - When it's due, from now.
     * @returns When it's moved.
     */
    const dueIn = (id: string, minutes: number) =>
      db
        .update(requestDeadline)
        .set({ dueAt: new Date(Date.now() + minutes * 60_000) })
        .where(and(eq(requestDeadline.requestId, id), eq(requestDeadline.kind, 'response')));
    await dueIn(soon.id, 60);
    const before = await countOverdueRequests(ctx, support);
    await dueIn(late.id, -60);

    /**
     * The titles of the company's requests as a reader lists them.
     *
     * @param reader - Who reads them.
     * @param options - The sort, direction and filter.
     * @returns The titles, in order.
     */
    const titles = async (reader: typeof support, options: Parameters<typeof listRequests>[2]) =>
      (await listRequests(ctx, reader, { company: company.id, ...options })).items.map(
        ({ title }) => title,
      );
    expect(await titles(support, { sort: 'due', dir: 'asc' })).toEqual([
      'An hour late',
      'Due in an hour',
      'No deadlines',
    ]);
    expect(await titles(support, { sort: 'due', dir: 'desc' })).toEqual([
      'Due in an hour',
      'An hour late',
      'No deadlines',
    ]);
    expect(await titles(support, { deadline: 'overdue' })).toEqual(['An hour late']);
    expect(await countOverdueRequests(ctx, support)).toBe(before + 1);

    // For someone at the company: the latest activity first, and everything.
    expect(await titles(client, { sort: 'due', deadline: 'overdue' })).toEqual([
      'No deadlines',
      'An hour late',
      'Due in an hour',
    ]);
    expect(await countOverdueRequests(ctx, client)).toBe(0);
  });
});
