/**
 * @file Integration tests for correcting and removing logged time (decision
 * 0066): what a correction keeps and changes, whose time who may correct,
 * the colleagues it may be given to, a colleague who left, changes made
 * meanwhile, the switch in Settings, the history and versions they leave,
 * and how the request's page shows changed time and who may change it.
 * Which roles may do it is in the authorization matrix.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { company as companyTable, queuedJob, requestTimeVersion, user } from '@/db/schema';
import { KEEP_TIME_WORKER } from '@/lib/requests';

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
  logTestTime,
  staffTime,
  storedRequest,
  storedTime,
  storeRequest,
  TIME_DAY,
  timeOn,
} from './test-helpers';
import { type ChangeTimeInput, changeTime, removeTime } from './time';

/**
 * Corrects time as the form sends it.
 *
 * @param actor - Who corrects it.
 * @param request - The request's ID.
 * @param time - The logged time's ID.
 * @param input - What differs from 40 minutes of whoever worked it, on {@link TIME_DAY}, that
 *   counts, as version 1.
 * @returns Whether it changed.
 */
function change(
  actor: Actor,
  request: string,
  time: string,
  input: Partial<Omit<ChangeTimeInput, 'request' | 'time'>> = {},
) {
  return changeTime(ctx, actor, {
    request,
    time,
    version: 1,
    worker: '',
    day: TIME_DAY,
    hours: '',
    minutes: '40',
    description: 'Replaced the toner.',
    counts: true,
    shown: false,
    ...input,
  });
}

/**
 * The versions of logged time, as they're stored.
 *
 * @param timeId - The logged time.
 * @returns Its versions, oldest first.
 */
function versionsOf(timeId: string) {
  return db
    .select()
    .from(requestTimeVersion)
    .where(eq(requestTimeVersion.timeId, timeId))
    .orderBy(requestTimeVersion.version);
}

describe('changeTime', () => {
  it('corrects time, keeping its rounding, and leaves a changed entry and a version', async () => {
    await timeOn(15);
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raisedAt = minutesAgo(60);
    const raised = await storeRequest(company.id, { lastActivityAt: raisedAt });
    const { id } = await logTestTime(support, raised.id, { hours: '1', minutes: '7' });
    // A new rounding is for time logged from then on.
    await timeOn(30);

    expect(
      await change(support, raised.id, id, {
        day: '2026-11-29',
        hours: '',
        minutes: '40',
        description: '  Replaced the drum.  ',
        counts: false,
      }),
    ).toEqual({ changed: true });

    const [stored] = await storedTime(raised.id);
    expect(stored).toMatchObject({
      userId: support.id,
      workedOn: '2026-11-29',
      minutes: 40,
      rounding: 15,
      roundedMinutes: 45,
      counts: false,
      description: 'Replaced the drum.',
      version: 2,
      removedAt: null,
    });
    const entries = await entriesOf(raised.id);
    expect(entries.map(({ kind, toValue, authorId }) => ({ kind, toValue, authorId }))).toEqual([
      { kind: 'time', toValue: 'logged', authorId: support.id },
      { kind: 'time', toValue: 'changed', authorId: support.id },
    ]);
    const versions = await versionsOf(id);
    expect(
      versions.map(({ version, minutes, entryId }) => ({ version, minutes, entryId })),
    ).toEqual([
      { version: 1, minutes: 67, entryId: entries[0]?.id },
      { version: 2, minutes: 40, entryId: entries[1]?.id },
    ]);
    expect(versions[1]).toMatchObject({
      workedOn: '2026-11-29',
      rounding: 15,
      roundedMinutes: 45,
      counts: false,
      description: 'Replaced the drum.',
    });
    // It moves nothing the company sees, and tells nobody.
    expect((await storedRequest(raised.id))?.lastActivityAt).toEqual(raisedAt);
    expect(await db.select().from(queuedJob)).toEqual([]);
  });

  it('changes nothing, and leaves no entry, when nothing changed', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);

    expect(
      await change(support, raised.id, id, { hours: '1', minutes: '15', worker: support.id }),
    ).toEqual({ changed: false });

    expect((await storedTime(raised.id))[0]?.version).toBe(1);
    expect(await entriesOf(raised.id)).toHaveLength(1);
  });

  it('never counts an internal request’s time', async () => {
    await timeOn();
    const support = await staffActor(db, 'support');
    const internal = await storeRequest(null, { createdBy: support.id });
    const { id } = await logTestTime(support, internal.id);

    await change(support, internal.id, id, { counts: true });

    expect((await storedTime(internal.id))[0]).toMatchObject({ minutes: 40, counts: false });
  });

  it('lets Support correct only their own time, and keep it theirs', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const colleague = await staffActor(db, 'support');
    const manager = await staffActor(db, 'manager');
    const raised = await storeRequest(company.id);
    const mine = await logTestTime(manager, raised.id, { worker: support.id });
    const theirs = await logTestTime(colleague, raised.id);

    // Time a Manager logged for them is theirs to correct.
    await change(support, raised.id, mine.id);
    await expect(change(support, raised.id, theirs.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      change(support, raised.id, mine.id, { version: 2, worker: colleague.id }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect((await storedTime(raised.id)).map(({ userId, version }) => [userId, version])).toEqual([
      [support.id, 2],
      [colleague.id, 1],
    ]);
  });

  it('lets a Manager correct anyone’s time and give it to a colleague who works on requests', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const colleague = await staffActor(db, 'support');
    const finance = await staffActor(db, 'finance');
    const client = await memberActor(db, company.id, 'client');
    const gone = await staffActor(db, 'support');
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, gone.id));
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);

    await change(manager, raised.id, id, { worker: colleague.id });

    expect((await storedTime(raised.id))[0]).toMatchObject({ userId: colleague.id, version: 2 });
    await Promise.all(
      [finance.id, client.id, gone.id, '0198a8c0-0000-7000-8000-000000000099'].map((worker) =>
        expect(change(manager, raised.id, id, { version: 2, worker })).rejects.toMatchObject({
          code: 'invalid',
          key: 'errors.time.notWorker',
        }),
      ),
    );
    expect((await storedTime(raised.id))[0]?.version).toBe(2);
  });

  it('keeps the time of a colleague who left, or whose account is gone, correctable', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const left = await staffActor(db, 'support');
    const removed = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const leftTime = await logTestTime(left, raised.id);
    const removedTime = await logTestTime(removed, raised.id);
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, left.id));
    await db.delete(user).where(eq(user.id, removed.id));

    await change(manager, raised.id, leftTime.id, { worker: KEEP_TIME_WORKER });
    await change(manager, raised.id, leftTime.id, { version: 2, minutes: '50', worker: left.id });
    await change(manager, raised.id, removedTime.id, { worker: KEEP_TIME_WORKER });

    expect(
      (await storedTime(raised.id)).map(({ userId, minutes, version }) => ({
        userId,
        minutes,
        version,
      })),
    ).toEqual([
      { userId: left.id, minutes: 50, version: 3 },
      { userId: null, minutes: 40, version: 2 },
    ]);
    // Whose account is gone can still be given to someone who works on requests.
    await change(manager, raised.id, removedTime.id, { version: 2, worker: manager.id });
    expect((await storedTime(raised.id))[1]?.userId).toBe(manager.id);
  });

  it('takes the same days and amounts as logging time', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);

    await expect(change(support, raised.id, id, { day: '2999-01-01' })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.time.day',
    });
    await expect(change(support, raised.id, id, { day: '1999-12-31' })).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.time.day',
    });
    await expect(change(support, raised.id, id, { hours: '', minutes: '0' })).rejects.toMatchObject(
      { code: 'invalid', key: 'errors.time.amount' },
    );
    await expect(
      change(support, raised.id, id, { hours: '24', minutes: '1' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.time.amount' });
    expect((await storedTime(raised.id))[0]?.version).toBe(1);
  });

  it('refuses a version that isn’t the time’s any more, and time removed meanwhile', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);
    await change(support, raised.id, id);

    await expect(change(support, raised.id, id, { minutes: '5' })).rejects.toMatchObject({
      code: 'conflict',
      key: 'errors.time.changed',
    });
    await removeTime(ctx, support, { request: raised.id, time: id, version: 2 });
    await expect(change(support, raised.id, id, { version: 2 })).rejects.toMatchObject({
      code: 'conflict',
      key: 'errors.time.changed',
    });
    expect((await storedTime(raised.id))[0]).toMatchObject({ minutes: 40, version: 3 });
  });

  it('finds no time that isn’t on the request', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const elsewhere = await storeRequest(company.id);
    const { id } = await logTestTime(support, elsewhere.id);

    await Promise.all(
      [id, 'not-an-id'].map((time) =>
        expect(change(support, raised.id, time)).rejects.toMatchObject({ code: 'not_found' }),
      ),
    );
    await expect(
      removeTime(ctx, support, { request: raised.id, time: id, version: 1 }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect((await storedTime(elsewhere.id))[0]?.version).toBe(1);
  });

  it('refuses a new colleague whose role lost request work, or a Manager who lost the right, meanwhile', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const colleague = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);

    // A role change holds the account's row; the change waits for it and then sees the new role.
    const lostWork = await atTheSameMoment(
      db,
      (tx) => tx.select({ id: user.id }).from(user).where(eq(user.id, colleague.id)).for('update'),
      () => change(manager, raised.id, id, { worker: colleague.id }),
      async (tx) => {
        await tx.update(user).set({ platformRole: 'finance' }).where(eq(user.id, colleague.id));
      },
    );
    expect(lostWork.second).toMatchObject({
      status: 'rejected',
      reason: { code: 'invalid', key: 'errors.time.notWorker' },
    });

    const lostRight = await atTheSameMoment(
      db,
      (tx) => tx.select({ id: user.id }).from(user).where(eq(user.id, manager.id)).for('update'),
      () => removeTime(ctx, manager, { request: raised.id, time: id, version: 1 }),
      async (tx) => {
        await tx.update(user).set({ platformRole: 'support' }).where(eq(user.id, manager.id));
      },
    );
    expect(lostRight.second).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } });
    expect((await storedTime(raised.id))[0]).toMatchObject({ version: 1, removedAt: null });
  });

  it('refuses everything while logging time is turned off', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);
    await saveSettings(db, { 'hours.enabled': false });

    await expect(change(support, raised.id, id)).rejects.toMatchObject({
      code: 'invalid',
      key: 'errors.time.off',
    });
    await expect(
      removeTime(ctx, support, { request: raised.id, time: id, version: 1 }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.time.off' });
    expect((await storedTime(raised.id))[0]).toMatchObject({ version: 1, removedAt: null });
  });

  it('refuses a deactivated company’s request, also when it’s deactivated meanwhile', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);

    const meanwhile = await deactivatedMeanwhile(support.id, company.id, () =>
      change(support, raised.id, id),
    );
    expect(meanwhile).toMatchObject({ status: 'rejected', reason: { code: 'invalid' } });
    await expect(
      removeTime(ctx, support, { request: raised.id, time: id, version: 1 }),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect((await storedTime(raised.id))[0]).toMatchObject({ version: 1, removedAt: null });
  });

  it('counts against the actor’s limit of request changes', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    // Logged by a Manager for them, so their own limit is untouched until it's filled.
    const manager = await staffActor(db, 'manager');
    const { id } = await logTestTime(manager, raised.id, { worker: support.id });
    await fillRateLimitBucket(
      db,
      `request-change:user:${support.id}`,
      RATE_LIMITS.requestChangesPerUser.limit,
    );

    await expect(change(support, raised.id, id)).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(
      removeTime(ctx, support, { request: raised.id, time: id, version: 1 }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

describe('removeTime', () => {
  it('removes time, keeping its row, and leaves a removed entry and a version', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id, { counts: false });

    await removeTime(ctx, support, { request: raised.id, time: id, version: 1 });

    const [stored] = await storedTime(raised.id);
    expect(stored).toMatchObject({ minutes: 75, version: 2, removedAt: expect.any(Date) });
    const entries = await entriesOf(raised.id);
    expect(entries.map(({ toValue }) => toValue)).toEqual(['logged', 'removed']);
    // Its last version is the time as it was when it was removed.
    expect((await versionsOf(id))[1]).toMatchObject({
      version: 2,
      entryId: entries[1]?.id,
      userId: support.id,
      minutes: 75,
      counts: false,
    });
    expect(await db.select().from(queuedJob)).toEqual([]);
    // It's gone from the Time card and its totals, and twice is once too many.
    expect((await getRequest(ctx, support, raised.id)).time).toMatchObject({
      entries: [],
      count: 0,
      totalMinutes: 0,
    });
    await expect(
      removeTime(ctx, support, { request: raised.id, time: id, version: 2 }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.time.changed' });
  });

  it('lets Support remove only their own time, and a Manager anyone’s', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const colleague = await staffActor(db, 'support');
    const manager = await staffActor(db, 'manager');
    const raised = await storeRequest(company.id);
    const theirs = await logTestTime(colleague, raised.id);

    await expect(
      removeTime(ctx, support, { request: raised.id, time: theirs.id, version: 1 }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await removeTime(ctx, manager, { request: raised.id, time: theirs.id, version: 1 });

    expect((await storedTime(raised.id))[0]?.removedAt).toEqual(expect.any(Date));
  });

  it('refuses a version that isn’t the time’s any more', async () => {
    await timeOn();
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);
    await change(support, raised.id, id);

    await expect(
      removeTime(ctx, support, { request: raised.id, time: id, version: 1 }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.time.changed' });
    expect((await storedTime(raised.id))[0]?.removedAt).toBeNull();
  });
});

describe('changed time on a request’s page', () => {
  it('shows how changed time was logged and changed, newest first, to every staff role', async () => {
    await timeOn(15);
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const finance = await staffActor(db, 'finance');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id, { minutes: '7', counts: false });
    const never = await logTestTime(manager, raised.id, { day: '2026-11-01' });
    await change(manager, raised.id, id, { minutes: '20' });

    const [changed, unchanged] =
      staffTime(await getRequest(ctx, finance, raised.id))?.entries ?? [];
    expect(changed).toMatchObject({ id, version: 2, mayChange: false });
    expect(changed?.versions).toEqual([
      expect.objectContaining({
        change: 'changed',
        by: expect.objectContaining({ name: manager.name }),
        minutes: 20,
        roundedMinutes: 30,
        counts: true,
        worker: expect.objectContaining({ name: support.name }),
      }),
      expect.objectContaining({
        change: 'logged',
        by: expect.objectContaining({ name: support.name }),
        minutes: 67,
        roundedMinutes: 75,
        counts: false,
      }),
    ]);
    expect(unchanged).toMatchObject({ id: never.id, version: 1 });
    expect(unchanged).not.toHaveProperty('versions');
  });

  it('lets each reader change only the time they may correct', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    await logTestTime(support, raised.id, { day: '2026-11-02' });
    await logTestTime(manager, raised.id, { day: '2026-11-01' });

    /**
     * Whether a reader may change each entry, the newest day first.
     *
     * @param reader - Who reads the page.
     * @returns What they may change.
     */
    const mayChange = async (reader: Actor) =>
      staffTime(await getRequest(ctx, reader, raised.id))?.entries.map((entry) => entry.mayChange);
    expect(await mayChange(support)).toEqual([true, false]);
    expect(await mayChange(manager)).toEqual([true, true]);
    // Nobody changes the time of a deactivated company's request.
    await db
      .update(companyTable)
      .set({ deactivatedAt: new Date() })
      .where(eq(companyTable.id, company.id));
    expect(await mayChange(manager)).toEqual([false, false]);
  });

  it('shows each correction and removal in the staff’s conversation, as it left the time', async () => {
    await timeOn();
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const raised = await storeRequest(company.id);
    const { id } = await logTestTime(support, raised.id);
    await change(manager, raised.id, id, { minutes: '30' });
    await removeTime(ctx, manager, { request: raised.id, time: id, version: 2 });

    const { entries } = await getRequest(ctx, manager, raised.id);
    expect(entries.map(({ to, time }) => ({ to, minutes: time?.roundedMinutes }))).toEqual([
      { to: 'logged', minutes: 75 },
      { to: 'changed', minutes: 30 },
      { to: 'removed', minutes: 30 },
    ]);
  });
});
