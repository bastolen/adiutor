/**
 * @file Integration tests for the job that works open requests' SLA
 * deadlines out again: queued when a company's SLA changes, giving its open
 * requests deadlines and taking them away (keeping one that passed already
 * as missed), going on in chunks, keeping a deadline decided under an SLA the
 * company no longer has, and queued once for several changes in a row.
 */
import { and, eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { queuedJob, request, requestDeadline } from '@/db/schema';

import {
  createCompany,
  memberActor,
  queuedJobKinds,
  setupTestContext,
  staffActor,
} from '../../../../tests/integration/helpers';
import { queueDeadlineSweep } from '../../queue';
import { getRequest, raiseRequest, replyToRequest } from '../../requests';
import { addSla, setCompanySla } from '../../slas';
import { workOutOpenDeadlines } from './request-deadlines';

const { ctx, db } = setupTestContext();

describe('working open requests’ deadlines out again', () => {
  it('gives the open requests of a company that gets an SLA their deadlines, and takes them away again', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const open = await raiseRequest(ctx, client, {
      companyId: company.id,
      title: 'The printer is broken',
      description: 'It prints blank pages.',
      type: 'bug',
    });
    const { id: sla } = await addSla(ctx, admin, {
      name: 'Priority',
      times: [
        {
          type: 'bug',
          counting: 'all_days',
          responseHours: '1',
          responseMinutes: '',
          resolutionHours: '',
          resolutionMinutes: '',
        },
      ],
    });
    /**
     * The request's deadlines, by kind.
     *
     * @returns Each deadline's state and time.
     */
    const deadlines = async () =>
      Object.fromEntries(
        (
          await db
            .select({
              kind: requestDeadline.kind,
              state: requestDeadline.state,
              targetMinutes: requestDeadline.targetMinutes,
            })
            .from(requestDeadline)
            .where(eq(requestDeadline.requestId, open.id))
        ).map((row) => [row.kind, row]),
      );

    await setCompanySla(ctx, admin, { company: company.id, sla });
    expect(await queuedJobKinds(db)).toContain('request-deadlines');
    expect(
      await workOutOpenDeadlines(ctx, { companyId: company.id, slaId: null, after: null }),
    ).toEqual({ count: 1, next: null });
    expect(await deadlines()).toEqual({
      response: { kind: 'response', state: 'running', targetMinutes: 60 },
    });

    await setCompanySla(ctx, admin, { company: company.id, sla: '' });
    await workOutOpenDeadlines(ctx, { companyId: company.id, slaId: null, after: null });
    expect(await deadlines()).toEqual({});
  });
});

describe('a company losing its SLA', () => {
  it('keeps a deadline that passed already as missed, and drops one that hadn’t', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const { id: sla } = await addSla(ctx, admin, {
      name: 'Hours',
      times: [
        {
          type: 'bug',
          counting: 'all_days',
          responseHours: '1',
          responseMinutes: '',
          resolutionHours: '48',
          resolutionMinutes: '',
        },
      ],
    });
    await setCompanySla(ctx, admin, { company: company.id, sla });
    const raised = await raiseRequest(ctx, client, {
      companyId: company.id,
      title: 'The printer is broken',
      description: 'It prints blank pages.',
      type: 'bug',
    });
    // Raised two hours ago: the response passed an hour ago.
    await db
      .update(request)
      .set({ createdAt: sql`${request.createdAt} - interval '2 hours'` })
      .where(eq(request.id, raised.id));
    await db
      .update(requestDeadline)
      .set({ dueAt: sql`${requestDeadline.dueAt} - interval '2 hours'` })
      .where(eq(requestDeadline.requestId, raised.id));

    await setCompanySla(ctx, admin, { company: company.id, sla: '' });
    await workOutOpenDeadlines(ctx, { companyId: company.id, slaId: null, after: null });

    const rows = await db
      .select({ kind: requestDeadline.kind, state: requestDeadline.state })
      .from(requestDeadline)
      .where(eq(requestDeadline.requestId, raised.id));
    expect(rows).toEqual([{ kind: 'response', state: 'missed' }]);
  });
});

describe('a deadline decided under another SLA', () => {
  it('stays when the company gets another SLA, without the old one’s name', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const support = await staffActor(db, 'support');
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const { id: first } = await addSla(ctx, admin, {
      name: 'With bugs',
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
    await setCompanySla(ctx, admin, { company: company.id, sla: first });
    const raised = await raiseRequest(ctx, client, {
      companyId: company.id,
      title: 'The printer is broken',
      description: 'It prints blank pages.',
      type: 'bug',
    });
    await replyToRequest(ctx, support, { request: raised.id, body: 'We’re on it.' });
    const { id: other } = await addSla(ctx, admin, { name: 'Without bugs', times: [] });

    await setCompanySla(ctx, admin, { company: company.id, sla: other });
    await workOutOpenDeadlines(ctx, { companyId: company.id, slaId: null, after: null });

    const seen = await getRequest(ctx, client, raised.id);
    expect(seen.deadlines.slaName).toBeNull();
    expect(seen.deadlines.deadlines).toMatchObject([{ kind: 'response', status: 'met' }]);
  });
});

describe('queueing a sweep', () => {
  /**
   * The sweeps waiting to start.
   *
   * @returns Their payloads.
   */
  const waiting = async () =>
    (
      await db
        .select({ payload: queuedJob.payload })
        .from(queuedJob)
        .where(and(eq(queuedJob.kind, 'request-deadlines'), eq(queuedJob.status, 'queued')))
    ).map(({ payload }) => payload);

  it('queues one for several changes in a row, and another once it has started', async () => {
    const company = await createCompany(db);
    await db.delete(queuedJob).where(eq(queuedJob.kind, 'request-deadlines'));

    expect(await queueDeadlineSweep(db, { companyId: company.id, slaId: null })).toBe(true);
    expect(await queueDeadlineSweep(db, { companyId: company.id, slaId: null })).toBe(false);
    expect(await waiting()).toEqual([{ companyId: company.id, slaId: null, after: null }]);

    // Once it runs, a change after it needs a sweep of its own.
    await db
      .update(queuedJob)
      .set({ status: 'running' })
      .where(eq(queuedJob.kind, 'request-deadlines'));
    expect(await queueDeadlineSweep(db, { companyId: company.id, slaId: null })).toBe(true);
  });

  it('leaves a company’s sweep out while one of every company’s waits', async () => {
    const company = await createCompany(db);
    await db.delete(queuedJob).where(eq(queuedJob.kind, 'request-deadlines'));

    await queueDeadlineSweep(db, { companyId: null, slaId: null });

    expect(await queueDeadlineSweep(db, { companyId: company.id, slaId: null })).toBe(false);
    expect(await waiting()).toEqual([{ companyId: null, slaId: null, after: null }]);
  });
});
