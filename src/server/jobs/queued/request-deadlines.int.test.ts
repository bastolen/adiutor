/**
 * @file Integration tests for the job that works open requests' SLA
 * deadlines out again: queued when a company's SLA changes, giving its open
 * requests deadlines and taking them away, and going on in chunks.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { requestDeadline } from '@/db/schema';

import {
  createCompany,
  memberActor,
  queuedJobKinds,
  setupTestContext,
  staffActor,
} from '../../../../tests/integration/helpers';
import { raiseRequest } from '../../requests';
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
