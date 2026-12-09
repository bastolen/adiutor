/**
 * @file Integration tests for what someone at the company reads of the time
 * on a request (decision 0069): nothing before the company has a bundle,
 * then only the time worked from its first bundle's first day that counts
 * or is shown to it, without the staff's details; "Show to the company" as
 * logging and correcting time store it; and the staff whose time the company
 * sees, whom it may mention.
 */
import { describe, expect, it } from 'vitest';

import {
  createCompany,
  memberActor,
  saveSettings,
  staffActor,
  storeBundle,
  storeTime,
} from '../../../tests/integration/helpers';
import { getRequest } from './detail';
import { listMentionable } from './mentions';
import { ctx, db, logTestTime, storedTime, storeRequest, TIME_DAY, timeOn } from './test-helpers';
import { changeTime } from './time';

/**
 * A company's request with time of every kind on it, worked by three staff
 * members: before its bundle, counted and rounded up, not counted but shown,
 * hidden, and removed. Its bundle starts on 1 November 2026.
 *
 * @returns The company, the request and who worked which time.
 */
async function setUp() {
  await timeOn();
  const company = await createCompany(db);
  const raised = await storeRequest(company.id);
  const counted = await staffActor(db, 'support', 'counted.time@adiutor.test');
  const shown = await staffActor(db, 'support', 'shown.time@adiutor.test');
  const hidden = await staffActor(db, 'support', 'hidden.time@adiutor.test');
  await storeBundle(db, company.id, { minutes: 600, startsOn: '2026-11-01' });
  await storeTime(db, raised.id, counted.id, { workedOn: '2026-10-31', minutes: 45 });
  await storeTime(db, raised.id, counted.id, {
    workedOn: '2026-11-02',
    minutes: 20,
    rounding: 15,
    roundedMinutes: 30,
    description: 'Counted.',
  });
  await storeTime(db, raised.id, shown.id, {
    workedOn: '2026-11-03',
    minutes: 7,
    rounding: 15,
    roundedMinutes: 15,
    counts: false,
    shown: true,
    description: 'Shown.',
  });
  await storeTime(db, raised.id, hidden.id, { workedOn: '2026-11-04', counts: false });
  await storeTime(db, raised.id, counted.id, { workedOn: '2026-11-05', removedAt: new Date() });
  return { company, raised, counted, shown, hidden };
}

describe('the time someone at the company reads on a request', () => {
  it('is only what counts or is shown to it, from its first bundle on', async () => {
    const { company, raised } = await setUp();
    const client = await memberActor(db, company.id, 'client');

    const { time } = await getRequest(ctx, client, raised.id);

    expect(time).toEqual({
      audience: 'company',
      entries: [
        {
          id: expect.any(String),
          day: '2026-11-03',
          worker: expect.objectContaining({ name: 'shown.time', side: 'staff', userId: null }),
          // Time that doesn't count shows as it was typed.
          minutes: 7,
          counts: false,
          description: 'Shown.',
        },
        {
          id: expect.any(String),
          day: '2026-11-02',
          worker: expect.objectContaining({ name: 'counted.time' }),
          minutes: 30,
          counts: true,
          description: 'Counted.',
        },
      ],
      count: 2,
      countedMinutes: 30,
    });
  });

  it('is the same for each of the company’s roles', async () => {
    const { company, raised } = await setUp();

    for (const role of ['admin', 'client', 'watcher'] as const) {
      // eslint-disable-next-line no-await-in-loop -- one role after another, on one database
      const actor = await memberActor(db, company.id, role, `${role}.time@adiutor.test`);
      // eslint-disable-next-line no-await-in-loop -- as above
      expect((await getRequest(ctx, actor, raised.id)).time).toMatchObject({
        audience: 'company',
        count: 2,
      });
    }
  });

  it('is nothing before the company has a bundle, or while logging time is off', async () => {
    await timeOn();
    const company = await createCompany(db);
    const raised = await storeRequest(company.id);
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    await logTestTime(support, raised.id);

    expect((await getRequest(ctx, client, raised.id)).time).toBeNull();

    await storeBundle(db, company.id, { minutes: 60, startsOn: TIME_DAY });
    expect((await getRequest(ctx, client, raised.id)).time).toMatchObject({ count: 1 });

    await saveSettings(db, { 'hours.enabled': false });
    expect((await getRequest(ctx, client, raised.id)).time).toBeNull();
  });

  it('is nothing when the company sees none of the time', async () => {
    await timeOn();
    const company = await createCompany(db);
    const raised = await storeRequest(company.id);
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    await storeBundle(db, company.id, { minutes: 60, startsOn: '2026-11-01' });
    await logTestTime(support, raised.id, { counts: false });

    expect((await getRequest(ctx, client, raised.id)).time).toBeNull();
  });
});

describe('Show to the company', () => {
  it('is stored only for time that does not count, on a company’s request', async () => {
    await timeOn();
    const company = await createCompany(db);
    const raised = await storeRequest(company.id);
    const internal = await storeRequest(null);
    const support = await staffActor(db, 'support');

    await logTestTime(support, raised.id, { counts: false, shown: true, day: '2026-11-01' });
    await logTestTime(support, raised.id, { counts: true, shown: true, day: '2026-11-02' });
    await logTestTime(support, internal.id, { counts: true, shown: true });

    expect(
      (await storedTime(raised.id)).map(({ workedOn, counts, shown }) => ({
        workedOn,
        counts,
        shown,
      })),
    ).toEqual(
      expect.arrayContaining([
        { workedOn: '2026-11-01', counts: false, shown: true },
        { workedOn: '2026-11-02', counts: true, shown: false },
      ]),
    );
    expect(await storedTime(internal.id)).toEqual([
      expect.objectContaining({ counts: false, shown: false }),
    ]);
  });

  it('is a change of its own, and is dropped once the time counts', async () => {
    await timeOn();
    const company = await createCompany(db);
    const raised = await storeRequest(company.id);
    const support = await staffActor(db, 'support');
    const { id } = await logTestTime(support, raised.id, { counts: false });
    const fields = {
      request: raised.id,
      time: id,
      worker: '',
      day: TIME_DAY,
      hours: '1',
      minutes: '15',
      description: 'Replaced the toner.',
    };

    expect(
      await changeTime(ctx, support, { ...fields, version: 1, counts: false, shown: true }),
    ).toMatchObject({ changed: true });
    expect(await storedTime(raised.id)).toEqual([
      expect.objectContaining({ version: 2, counts: false, shown: true }),
    ]);
    expect(
      await changeTime(ctx, support, { ...fields, version: 2, counts: true, shown: true }),
    ).toMatchObject({ changed: true });
    expect(await storedTime(raised.id)).toEqual([
      expect.objectContaining({ version: 3, counts: true, shown: false }),
    ]);
  });
});

describe('the staff someone at the company may mention', () => {
  it('include who worked the time it sees, and nobody whose time it does not', async () => {
    const { company, raised } = await setUp();
    const client = await memberActor(db, company.id, 'client');

    /**
     * The names of the staff the client may mention.
     *
     * @returns Their names.
     */
    const staffNames = async () =>
      (await listMentionable(ctx, client, { request: raised.id }))
        .filter(({ staff }) => staff)
        .map(({ name }) => name)
        .sort();

    expect(await staffNames()).toEqual(['counted.time', 'shown.time']);

    await saveSettings(db, { 'hours.enabled': false });
    expect(await staffNames()).toEqual([]);
  });
});
