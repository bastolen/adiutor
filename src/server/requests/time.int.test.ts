/**
 * @file Integration tests for logging time on a request (decision 0066):
 * rounding, what counts, whose time it is, the days and amounts it takes,
 * the switch in Settings, the history it leaves, and who reads it on the
 * request's page. Which roles may log time is in the authorization matrix,
 * and logging it while signed in as someone in `signed-in-as.int.test.ts`.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { queuedJob, requestTime, requestTimeVersion, user } from '@/db/schema';

import {
  atTheSameMoment,
  createCompany,
  fillRateLimitBucket,
  memberActor,
  minutesAgo,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { RATE_LIMITS } from '../rate-limit';
import { getRequest } from './detail';
import {
  ctx,
  db,
  deactivatedMeanwhile,
  entriesOf,
  storedRequest,
  storeRequest,
  storeRequestType,
} from './test-helpers';
import { type LogTimeInput, logTime } from './time';

/** A day that has passed, whatever the zone. */
const DAY = '2026-11-30';

/**
 * Turns logging time on, with a rounding.
 *
 * @param rounding - What it's rounded up to; to the minute by default.
 */
async function timeOn(rounding: 1 | 5 | 10 | 15 | 30 = 1): Promise<void> {
  await saveSettings(db, { 'hours.enabled': true, 'hours.rounding': rounding });
}

/**
 * Logs time as the form sends it.
 *
 * @param actor - Who logs it.
 * @param request - The request's ID.
 * @param input - What differs from an hour and a quarter of the actor's own, on {@link DAY}, that
 *   counts.
 * @returns The logged time's ID.
 */
function log(actor: Actor, request: string, input: Partial<Omit<LogTimeInput, 'request'>> = {}) {
  return logTime(ctx, actor, {
    request,
    worker: '',
    day: DAY,
    hours: '1',
    minutes: '15',
    description: 'Replaced the toner.',
    counts: true,
    ...input,
  });
}

/**
 * The time logged on a request, as it's stored.
 *
 * @param requestId - The request.
 * @returns The rows, oldest first.
 */
async function timeOf(requestId: string) {
  return db
    .select()
    .from(requestTime)
    .where(eq(requestTime.requestId, requestId))
    .orderBy(requestTime.id);
}

describe('logTime', () => {
  it('logs time, rounded up as Settings says, and keeps the time as typed', async () => {
    await timeOn(15);
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raisedAt = minutesAgo(60);
    const raised = await storeRequest(company.id, { lastActivityAt: raisedAt });

    const { id } = await log(support, String(raised.number), {
      hours: '1',
      minutes: '7',
      description: '  Replaced the toner.  ',
    });

    expect(await timeOf(raised.id)).toEqual([
      expect.objectContaining({
        id,
        userId: support.id,
        workedOn: DAY,
        minutes: 67,
        rounding: 15,
        roundedMinutes: 75,
        counts: true,
        shown: false,
        description: 'Replaced the toner.',
        version: 1,
        removedAt: null,
      }),
    ]);
    // A `time` entry by the one who logged it, which is the time's first version.
    const [entry, ...others] = await entriesOf(raised.id);
    expect(others).toEqual([]);
    expect(entry).toMatchObject({
      kind: 'time',
      authorId: support.id,
      authorSide: 'staff',
      toValue: 'logged',
      fromValue: null,
      signedInAs: false,
    });
    const versions = await db
      .select()
      .from(requestTimeVersion)
      .where(eq(requestTimeVersion.timeId, id));
    expect(versions).toEqual([
      expect.objectContaining({
        entryId: entry?.id,
        version: 1,
        userId: support.id,
        workedOn: DAY,
        minutes: 67,
        rounding: 15,
        roundedMinutes: 75,
        counts: true,
        description: 'Replaced the toner.',
      }),
    ]);
    // It moves nothing the company sees, and tells nobody.
    expect((await storedRequest(raised.id))?.lastActivityAt).toEqual(raisedAt);
    expect(await db.select().from(queuedJob)).toEqual([]);
  });

  it('logs time that doesn’t count, and never counts an internal request’s', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const internal = await storeRequest(null, { createdBy: support.id });

    await log(support, raised.id, { counts: false });
    await log(support, internal.id, { counts: true });

    expect((await timeOf(raised.id)).map(({ counts }) => counts)).toEqual([false]);
    expect((await timeOf(internal.id)).map(({ counts }) => counts)).toEqual([false]);
  });

  it('logs time on a closed request', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id, { status: 'done' });

    await log(support, raised.id);

    expect(await timeOf(raised.id)).toHaveLength(1);
  });

  it('refuses everything while logging time is turned off', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await expect(log(support, raised.id)).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.time.off',
    });
    expect(await timeOf(raised.id)).toEqual([]);
    expect(await entriesOf(raised.id)).toEqual([]);
  });

  it.each([
    ['nothing', '', ''],
    ['no time at all', '0', '0'],
    ['more than a day', '24', '1'],
    ['more than 24 hours', '25', ''],
    ['60 minutes', '', '60'],
    ['part of an hour', '1.5', ''],
    ['a negative time', '-1', ''],
  ])('refuses %s', async (_label, hours, minutes) => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await expect(log(support, raised.id, { hours, minutes })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.time.amount',
    });
    expect(await timeOf(raised.id)).toEqual([]);
  });

  it('takes a whole day, and minutes alone', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await log(support, raised.id, { hours: '24', minutes: '0' });
    await log(support, raised.id, { hours: '', minutes: '5' });

    expect((await timeOf(raised.id)).map(({ minutes }) => minutes)).toEqual([1440, 5]);
  });

  it.each([
    ['a day still to come', '2999-01-01'],
    ['a day before 2000', '1999-12-31'],
  ])('refuses %s', async (_label, day) => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await expect(log(support, raised.id, { day })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.time.day',
    });
  });

  it.each([
    ['a day that doesn’t exist', { day: '2026-02-30' }],
    ['what isn’t a day', { day: 'yesterday' }],
    ['nothing said about what was done', { description: '   ' }],
    ['what was done on two lines', { description: 'Replaced\nthe toner.' }],
    ['what was done in more than 300 characters', { description: 'x'.repeat(301) }],
    ['a colleague who isn’t a user ID', { worker: 'sam' }],
  ])('refuses %s', async (_label, input) => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const raised = await storeRequest(company.id);

    await expect(log(manager, raised.id, input)).rejects.toBeInstanceOf(ZodError);
    expect(await timeOf(raised.id)).toEqual([]);
  });

  it('logs time for a colleague, for a Manager', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    await log(manager, raised.id, { worker: support.id });

    expect((await timeOf(raised.id)).map(({ userId }) => userId)).toEqual([support.id]);
    expect((await entriesOf(raised.id)).map(({ authorId }) => authorId)).toEqual([manager.id]);
    // Their own ID is their own time.
    await log(manager, raised.id, { worker: manager.id });
    expect((await timeOf(raised.id)).map(({ userId }) => userId)).toEqual([support.id, manager.id]);
  });

  it('logs time only for a colleague who works on requests and is active', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const finance = await staffActor(db, 'finance');
    const client = await memberActor(db, company.id, 'client');
    const gone = await staffActor(db, 'support');
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, gone.id));
    const raised = await storeRequest(company.id);

    await Promise.all(
      [finance.id, client.id, gone.id, '0198a8c0-0000-7000-8000-000000000099'].map((worker) =>
        expect(log(manager, raised.id, { worker })).rejects.toMatchObject({
          code: 'invalid',
          key: 'errors.time.notWorker',
        }),
      ),
    );
    expect(await timeOf(raised.id)).toEqual([]);
  });

  it('refuses a colleague whose role lost request work, or a Manager who lost the right, meanwhile', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);

    // A role change holds the account's row; logging waits for it and then sees the new role.
    const lostWork = await atTheSameMoment(
      db,
      (tx) => tx.select({ id: user.id }).from(user).where(eq(user.id, support.id)).for('update'),
      () => log(manager, raised.id, { worker: support.id }),
      async (tx) => {
        await tx.update(user).set({ platformRole: 'finance' }).where(eq(user.id, support.id));
      },
    );
    expect(lostWork.second).toMatchObject({
      status: 'rejected',
      reason: { code: 'invalid', key: 'errors.time.notWorker' },
    });

    const colleague = await staffActor(db, 'support');
    const lostRight = await atTheSameMoment(
      db,
      (tx) => tx.select({ id: user.id }).from(user).where(eq(user.id, manager.id)).for('update'),
      () => log(manager, raised.id, { worker: colleague.id }),
      async (tx) => {
        await tx.update(user).set({ platformRole: 'support' }).where(eq(user.id, manager.id));
      },
    );
    expect(lostRight.second).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } });
    expect(await timeOf(raised.id)).toEqual([]);
  });

  it('refuses a deactivated company’s request, also when it’s deactivated meanwhile', async () => {
    await timeOn();
    const support = await staffActor(db, 'support');
    const deactivated = await createCompany(db, { deactivated: true });
    const before = await storeRequest(deactivated.id);
    const company = await createCompany(db);
    const raised = await storeRequest(company.id);

    await expect(log(support, before.id)).rejects.toMatchObject({ code: 'invalid' });
    const meanwhile = await deactivatedMeanwhile(support.id, company.id, () =>
      log(support, raised.id),
    );
    expect(meanwhile).toMatchObject({ status: 'rejected', reason: { code: 'invalid' } });
    expect(await timeOf(raised.id)).toEqual([]);
  });

  it('counts against the actor’s limit of request changes', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await fillRateLimitBucket(
      db,
      `request-change:user:${support.id}`,
      RATE_LIMITS.requestChangesPerUser.limit,
    );

    await expect(log(support, raised.id)).rejects.toMatchObject({ code: 'rate_limited' });
    expect(await timeOf(raised.id)).toEqual([]);
  });
});

describe('the time on a request’s page', () => {
  it('shows the staff every entry, its totals and what they may do', async () => {
    await timeOn(15);
    const company = await createCompany(db);
    const type = await storeRequestType({ timeCounts: false });
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const finance = await staffActor(db, 'finance');
    const raised = await storeRequest(company.id, { type: type.key });
    await log(support, raised.id, { day: '2026-11-02', hours: '', minutes: '50' });
    await log(manager, raised.id, { day: '2026-11-03', hours: '2', minutes: '', counts: false });

    const { time } = await getRequest(ctx, manager, raised.id);
    expect(time).toMatchObject({
      count: 2,
      totalMinutes: 180,
      countedMinutes: 60,
      mayLog: true,
      mayLogForOthers: true,
      countsByDefault: false,
      mayCount: true,
      rounding: 15,
    });
    // The newest day first.
    expect(
      time?.entries.map(({ day, minutes, roundedMinutes, counts, worker }) => ({
        day,
        minutes,
        roundedMinutes,
        counts,
        worker: worker.userId,
      })),
    ).toEqual([
      { day: '2026-11-03', minutes: 120, roundedMinutes: 120, counts: false, worker: manager.id },
      { day: '2026-11-02', minutes: 50, roundedMinutes: 60, counts: true, worker: support.id },
    ]);
    expect((await getRequest(ctx, support, raised.id)).time).toMatchObject({
      mayLog: true,
      mayLogForOthers: false,
    });
    expect((await getRequest(ctx, finance, raised.id)).time).toMatchObject({
      count: 2,
      mayLog: false,
      mayLogForOthers: false,
    });
  });

  it('shows each change of time in the staff’s conversation, as it was left', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await log(manager, raised.id, { worker: support.id, counts: false });

    const [entry] = (await getRequest(ctx, manager, raised.id)).entries;
    expect(entry).toMatchObject({
      kind: 'time',
      to: 'logged',
      time: {
        day: DAY,
        roundedMinutes: 75,
        counts: false,
        worker: { userId: support.id, side: 'staff' },
        workerIsAuthor: false,
      },
    });
  });

  it('shows someone at the company none of it', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    const raised = await storeRequest(company.id);
    await log(support, raised.id);

    const detail = await getRequest(ctx, client, raised.id);
    expect(detail.time).toBeNull();
    expect(detail.entries).toEqual([]);
  });

  it('shows nothing about time while logging it is turned off, and keeps what was logged', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await log(support, raised.id);
    await saveSettings(db, { 'hours.enabled': false });

    const detail = await getRequest(ctx, support, raised.id);
    expect(detail.time).toBeNull();
    expect(detail.entries).toEqual([]);
    expect(await timeOf(raised.id)).toHaveLength(1);
  });

  it('lets nobody log time on a deactivated company’s request', async () => {
    await timeOn();
    const support = await staffActor(db, 'support');
    const company = await createCompany(db, { deactivated: true });
    const raised = await storeRequest(company.id);

    expect((await getRequest(ctx, support, raised.id)).time).toMatchObject({ mayLog: false });
  });

  it('says an internal request’s time can’t count', async () => {
    await timeOn();
    const support = await staffActor(db, 'support');
    const internal = await storeRequest(null, { createdBy: support.id });

    expect((await getRequest(ctx, support, internal.id)).time).toMatchObject({
      mayCount: false,
      countsByDefault: false,
    });
  });
});
