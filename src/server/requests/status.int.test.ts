/**
 * @file Integration tests for changing a request's status. Which roles may
 * change it is in the authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { queuedJob, requestEntry } from '@/db/schema';
import { REQUEST_STATUSES } from '@/lib/requests';

import {
  createCompany,
  fillRateLimitBucket,
  inSequence,
  memberActor,
  minutesAgo,
  staffActor,
} from '../../../tests/integration/helpers';
import { RATE_LIMITS } from '../rate-limit';
import changeRequestStatus from './status';
import {
  changesOf,
  ctx,
  db,
  deactivatedMeanwhile,
  storeRequest,
  storedRequest,
} from './test-helpers';

/**
 * How many emails about requests wait in the queue.
 *
 * @returns The number of queued `request-update` jobs.
 */
async function queuedUpdates(): Promise<number> {
  return (await db.select().from(queuedJob).where(eq(queuedJob.kind, 'request-update'))).length;
}

describe('changeRequestStatus: the staff', () => {
  it('move a request through every status, each change in its history', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id, { lastActivityAt: minutesAgo(60) });

    const results = await inSequence(['todo', 'in_progress', 'waiting', 'done'], (status) =>
      changeRequestStatus(ctx, support, { request: String(raised.number), status }),
    );

    expect(results).toEqual([
      { changed: true, reopened: false, status: 'todo' },
      { changed: true, reopened: false, status: 'in_progress' },
      { changed: true, reopened: false, status: 'waiting' },
      { changed: true, reopened: false, status: 'done' },
    ]);
    expect(await changesOf(raised.id)).toEqual([
      ['status', 'open', 'todo', 'staff'],
      ['status', 'todo', 'in_progress', 'staff'],
      ['status', 'in_progress', 'waiting', 'staff'],
      ['status', 'waiting', 'done', 'staff'],
    ]);
    const after = await storedRequest(raised.id);
    expect(after).toMatchObject({ status: 'done', reopenedAt: null });
    expect(after?.lastActivityAt.getTime()).toBeGreaterThan(minutesAgo(1).getTime());
  });

  it('marks a change that came another way, e.g. through the API', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await changeRequestStatus(
      ctx,
      support,
      { request: String(raised.number), status: 'todo' },
      { via: 'api' },
    );

    expect(
      await db
        .select({ via: requestEntry.via })
        .from(requestEntry)
        .where(eq(requestEntry.requestId, raised.id)),
    ).toEqual([{ via: 'api' }]);
  });

  it('can set any status from any other', async () => {
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const raised = await storeRequest(company.id, { status: 'cancelled' });

    // Waiting for approval comes only with a solution (`replyToRequest`), never picked.
    const moves = await inSequence(
      REQUEST_STATUSES.filter((status) => status !== 'proposed').reverse(),
      async (status) =>
        (await changeRequestStatus(ctx, manager, { request: raised.id, status })).changed,
    );

    // Cancelled to cancelled changes nothing; every other move does.
    expect(moves).toEqual([false, true, true, true, true, true]);
  });

  it('reopen a request by giving a closed one a status that is worked on', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id, { status: 'done' });

    expect(
      await changeRequestStatus(ctx, support, { request: raised.id, status: 'in_progress' }),
    ).toEqual({ changed: true, reopened: true, status: 'in_progress' });
    const reopened = await storedRequest(raised.id);
    expect(reopened?.reopenedAt?.getTime()).toBeGreaterThan(minutesAgo(1).getTime());

    // It stays marked while it's worked on, and loses the mark when it's closed again.
    await changeRequestStatus(ctx, support, { request: raised.id, status: 'waiting' });
    expect((await storedRequest(raised.id))?.reopenedAt).toEqual(reopened?.reopenedAt);
    await changeRequestStatus(ctx, support, { request: raised.id, status: 'cancelled' });
    expect((await storedRequest(raised.id))?.reopenedAt).toBeNull();
  });

  it('do not reopen a request by moving it from done to cancelled', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id, { status: 'done' });

    await changeRequestStatus(ctx, support, { request: raised.id, status: 'cancelled' });

    expect(await storedRequest(raised.id)).toMatchObject({ status: 'cancelled', reopenedAt: null });
  });
});

describe('changeRequestStatus: the company', () => {
  it.each([
    ['open', 'done'],
    ['todo', 'done'],
    ['in_progress', 'cancelled'],
    ['waiting', 'cancelled'],
  ] as const)('closes a request that is %s as %s', async (from, to) => {
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const raised = await storeRequest(company.id, { status: from });

    const result = await changeRequestStatus(ctx, client, { request: raised.id, status: to });

    expect(result).toEqual({ changed: true, reopened: false, status: to });
    expect(await changesOf(raised.id)).toEqual([['status', from, to, 'company']]);
  });

  it.each(['done', 'cancelled'] as const)(
    'reopens a request that is %s, which makes it open again and says so',
    async (from) => {
      const company = await createCompany(db);
      const admin = await memberActor(db, company.id, 'admin');
      const raised = await storeRequest(company.id, { status: from });

      const result = await changeRequestStatus(ctx, admin, { request: raised.id, status: 'open' });

      expect(result).toEqual({ changed: true, reopened: true, status: 'open' });
      expect(await changesOf(raised.id)).toEqual([['status', from, 'open', 'company']]);
      const after = await storedRequest(raised.id);
      expect(after?.status).toBe('open');
      expect(after?.reopenedAt?.getTime()).toBeGreaterThan(minutesAgo(1).getTime());
    },
  );

  it.each(['todo', 'in_progress', 'waiting'])('may not set the status to %s', async (status) => {
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestStatus(ctx, client, { request: raised.id, status }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(await changesOf(raised.id)).toEqual([]);
  });

  it.each([
    ['cancel a request that is done', 'done', 'cancelled'],
    ['mark a cancelled request done', 'cancelled', 'done'],
    ['reopen a request the staff already work on again', 'todo', 'open'],
  ] as const)('is told the status changed when it tries to %s', async (_what, from, to) => {
    const company = await createCompany(db);
    const client = await memberActor(db, company.id, 'client');
    const raised = await storeRequest(company.id, { status: from });

    await expect(
      changeRequestStatus(ctx, client, { request: raised.id, status: to }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.requests.statusChanged' });
    expect(await storedRequest(raised.id)).toMatchObject({ status: from });
  });
});

describe('changeRequestStatus: refusals and no-ops', () => {
  it('leaves a request that already has the status as it is, without a line in its history', async () => {
    const company = await createCompany(db);
    const [client, support] = [
      await memberActor(db, company.id, 'client'),
      await staffActor(db, 'support'),
    ];
    const at = minutesAgo(60);
    const raised = await storeRequest(company.id, { status: 'done', lastActivityAt: at });

    // Both sides mark it done after it already was: neither is refused.
    expect(await changeRequestStatus(ctx, client, { request: raised.id, status: 'done' })).toEqual({
      changed: false,
      reopened: false,
      status: 'done',
    });
    expect(await changeRequestStatus(ctx, support, { request: raised.id, status: 'done' })).toEqual(
      {
        changed: false,
        reopened: false,
        status: 'done',
      },
    );
    expect(await changesOf(raised.id)).toEqual([]);
    expect((await storedRequest(raised.id))?.lastActivityAt).toEqual(at);
  });

  it('refuses a status that does not exist', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestStatus(ctx, support, { request: raised.id, status: 'closed' }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('refuses a change to a request of a deactivated company, also from the staff', async () => {
    const company = await createCompany(db, { deactivated: true });
    const manager = await staffActor(db, 'manager');
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestStatus(ctx, manager, { request: raised.id, status: 'done' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.companyDeactivated' });
    expect(await storedRequest(raised.id)).toMatchObject({ status: 'open' });
  });

  it('refuses a change from the staff when the company was deactivated while it was under way', async () => {
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const raised = await storeRequest(company.id);

    // The staff keep their rights in a deactivated company: only the company itself refuses this.
    const ended = await deactivatedMeanwhile(manager.id, company.id, () =>
      changeRequestStatus(ctx, manager, { request: raised.id, status: 'done' }),
    );

    expect(ended).toMatchObject({
      status: 'rejected',
      reason: { code: 'invalid', key: 'errors.companyDeactivated' },
    });
    expect(await storedRequest(raised.id)).toMatchObject({ status: 'open' });
    expect(await changesOf(raised.id)).toEqual([]);
  });

  it('stops at the limit of changes one person makes', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await fillRateLimitBucket(
      db,
      `request-change:user:${support.id}`,
      RATE_LIMITS.requestChangesPerUser.limit,
    );

    await expect(
      changeRequestStatus(ctx, support, { request: raised.id, status: 'todo' }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    expect(await storedRequest(raised.id)).toMatchObject({ status: 'open' });
  });
});

describe('changeRequestStatus: the status the reader saw', () => {
  it.each(['staff', 'client'] as const)(
    'refuses a change from %s when the status is not the one they saw, and changes nothing',
    async (side) => {
      const company = await createCompany(db);
      const actor =
        side === 'staff'
          ? await staffActor(db, 'support')
          : await memberActor(db, company.id, 'client');
      const at = minutesAgo(60);
      // A colleague closed it after the page showed it in progress.
      const raised = await storeRequest(company.id, { status: 'done', lastActivityAt: at });
      const queued = await queuedUpdates();

      await expect(
        changeRequestStatus(ctx, actor, {
          request: raised.id,
          status: side === 'staff' ? 'todo' : 'done',
          from: 'in_progress',
        }),
      ).rejects.toMatchObject({ code: 'conflict', key: 'errors.requests.statusChanged' });

      expect(await storedRequest(raised.id)).toMatchObject({ status: 'done', lastActivityAt: at });
      expect(await changesOf(raised.id)).toEqual([]);
      expect(await queuedUpdates()).toBe(queued);
    },
  );

  it('makes the change when the status is still the one the reader saw', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    const raised = await storeRequest(company.id, { status: 'in_progress' });

    expect(
      await changeRequestStatus(ctx, support, {
        request: raised.id,
        status: 'waiting',
        from: 'in_progress',
      }),
    ).toEqual({ changed: true, reopened: false, status: 'waiting' });
    expect(
      await changeRequestStatus(ctx, client, {
        request: raised.id,
        status: 'cancelled',
        from: 'waiting',
      }),
    ).toEqual({ changed: true, reopened: false, status: 'cancelled' });
    expect(await changesOf(raised.id)).toEqual([
      ['status', 'in_progress', 'waiting', 'staff'],
      ['status', 'waiting', 'cancelled', 'company'],
    ]);
  });

  it('overwrites whatever the status is without it, as before', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id, { status: 'done' });

    expect(await changeRequestStatus(ctx, support, { request: raised.id, status: 'todo' })).toEqual(
      { changed: true, reopened: true, status: 'todo' },
    );
  });

  it('refuses a status it does not know', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await expect(
      changeRequestStatus(ctx, support, { request: raised.id, status: 'todo', from: 'closed' }),
    ).rejects.toBeInstanceOf(ZodError);
    expect(await storedRequest(raised.id)).toMatchObject({ status: 'open' });
  });
});
