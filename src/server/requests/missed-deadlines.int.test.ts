/**
 * @file Integration tests for noting the SLA deadlines that passed: a line in
 * the conversation by nobody, once, for every reader; news for the webhooks
 * that chose the event only; no email and no new last activity; a deadline
 * worked out again before it's noted, so one that hasn't passed gets no line;
 * and a late reply's miss noted too.
 */
import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { queuedJob, request, requestDeadline, requestEntry } from '@/db/schema';

import {
  createCompany,
  memberActor,
  setupTestContext,
  staffActor,
  storeWebhook,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { addSla, setCompanySla } from '../slas';
import { getRequest } from './detail';
import noteMissedDeadlines from './missed-deadlines';
import raiseRequest from './raise';
import replyToRequest from './reply';

const { ctx, db } = setupTestContext();

let client: Actor;
let support: Actor;
let companyId: string;
let webhooks: { deadlines: string; others: string };

beforeEach(async () => {
  const admin = await staffActor(db, 'platform_admin');
  support = await staffActor(db, 'support');
  const company = await createCompany(db);
  companyId = company.id;
  client = await memberActor(db, company.id, 'client');
  const { id: sla } = await addSla(ctx, admin, {
    name: 'Standard',
    times: [
      {
        type: 'bug',
        counting: 'all_days',
        responseHours: '4',
        responseMinutes: '',
        resolutionHours: '48',
        resolutionMinutes: '',
      },
    ],
  });
  await setCompanySla(ctx, admin, { company: company.id, sla });
  webhooks = {
    deadlines: await storeWebhook(db, { name: 'Deadlines', events: ['deadline'] }),
    // A webhook from before the event: it never chose it.
    others: await storeWebhook(db, { name: 'Others' }),
  };
});

/**
 * Raises a bug, as raised that many hours ago with its deadlines worked out then.
 *
 * @param hoursAgo - How long ago.
 * @returns The request's ID.
 */
async function raiseEarlier(hoursAgo: number): Promise<string> {
  const { id } = await raiseRequest(ctx, client, {
    companyId,
    title: 'The printer is broken',
    description: 'It prints blank pages.',
    type: 'bug',
  });
  const back = sql`make_interval(hours => ${hoursAgo})`;
  await db
    .update(request)
    .set({
      createdAt: sql`${request.createdAt} - ${back}`,
      lastActivityAt: sql`${request.lastActivityAt} - ${back}`,
    })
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
  await db.delete(queuedJob);
  return id;
}

/**
 * The lines about deadlines in a request's history.
 *
 * @param requestId - The request.
 * @returns Each line's deadline and author.
 */
async function deadlineLines(requestId: string) {
  return db
    .select({ to: requestEntry.toValue, author: requestEntry.authorId })
    .from(requestEntry)
    .where(and(eq(requestEntry.requestId, requestId), eq(requestEntry.kind, 'deadline')));
}

/**
 * What's queued, as `<kind>:<webhook or person>:<event>`.
 *
 * @returns The queued jobs.
 */
async function queued(): Promise<string[]> {
  const rows = await db
    .select({ kind: queuedJob.kind, payload: queuedJob.payload })
    .from(queuedJob)
    .where(eq(queuedJob.kind, 'request-update'));
  return rows.map(({ payload }) => {
    const news = payload as { webhookId?: string; event: string };
    const to = news.webhookId === webhooks.deadlines ? 'deadlines' : (news.webhookId ?? 'person');
    return `${to}:${news.event}`;
  });
}

/**
 * A run's deadline with time to spare.
 *
 * @returns A minute from now.
 */
const later = () => new Date(Date.now() + 60_000);

describe('noting deadlines that passed', () => {
  it('adds a line by nobody once, tells only the webhooks that chose it, and emails nobody', async () => {
    const id = await raiseEarlier(5);
    const [before] = await db
      .select({ lastActivityAt: request.lastActivityAt })
      .from(request)
      .where(eq(request.id, id));

    expect(await noteMissedDeadlines(ctx, later())).toEqual({ noted: 1 });
    expect(await deadlineLines(id)).toEqual([{ to: 'response', author: null }]);
    expect(await queued()).toEqual(['deadlines:deadline']);
    const [after] = await db
      .select({ lastActivityAt: request.lastActivityAt })
      .from(request)
      .where(eq(request.id, id));
    expect(after?.lastActivityAt).toEqual(before?.lastActivityAt);

    // Once: a second run finds it noted.
    expect(await noteMissedDeadlines(ctx, later())).toEqual({ noted: 0 });
    expect(await deadlineLines(id)).toHaveLength(1);
  });

  it('shows the line to the company in the other changes, without anyone', async () => {
    const id = await raiseEarlier(5);
    await noteMissedDeadlines(ctx, later());

    const seen = await getRequest(ctx, client, id);

    expect(seen.entries.find(({ kind }) => kind === 'deadline')).toMatchObject({
      kind: 'deadline',
      to: 'response',
    });
  });

  it('works a deadline out again first, so one that hasn’t passed gets no line', async () => {
    const id = await raiseEarlier(1);
    // Stored as past due, though its history says it has three hours left.
    await db
      .update(requestDeadline)
      .set({ dueAt: sql`now() - interval '1 minute'` })
      .where(and(eq(requestDeadline.requestId, id), eq(requestDeadline.kind, 'response')));

    expect(await noteMissedDeadlines(ctx, later())).toEqual({ noted: 0 });
    expect(await deadlineLines(id)).toEqual([]);
    const [response] = await db
      .select({ state: requestDeadline.state, passedAt: requestDeadline.passedAt })
      .from(requestDeadline)
      .where(and(eq(requestDeadline.requestId, id), eq(requestDeadline.kind, 'response')));
    expect(response).toEqual({ state: 'running', passedAt: null });
  });

  it('notes a response a late reply missed', async () => {
    const id = await raiseEarlier(6);
    await replyToRequest(ctx, support, { request: id, body: 'Sorry for the wait.' });

    expect(await noteMissedDeadlines(ctx, later())).toEqual({ noted: 1 });
    expect(await deadlineLines(id)).toEqual([{ to: 'response', author: null }]);
  });

  it('starts no new work once its time is up', async () => {
    await raiseEarlier(5);

    expect(await noteMissedDeadlines(ctx, new Date(Date.now() - 1))).toEqual({ noted: 0 });
  });
});
