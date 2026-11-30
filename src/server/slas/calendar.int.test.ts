/**
 * @file Integration tests for the SLA calendar: the business hours and the
 * zone they're counted in, setting them (and refusing hours that don't hold
 * together), and adding, listing and removing closed days, each in the audit
 * log. Which roles may manage them is in the authorization matrix.
 */
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { auditEvents, setupTestContext, staffActor } from '../../../tests/integration/helpers';
import { writeSettings } from '../settings';
import {
  addClosedDay,
  getBusinessHours,
  listClosedDays,
  removeClosedDay,
  setBusinessHours,
} from './calendar';

const { ctx, db } = setupTestContext();

/**
 * The audit events' actions and details, oldest first.
 *
 * @returns Each event.
 */
async function events() {
  return auditEvents(db, { fields: ['action', 'details'] });
}

describe('the business hours', () => {
  it('are 09:00 to 17:00 on weekdays to begin with, in the default time zone', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await db.transaction((tx) =>
      writeSettings(tx, { 'staff.default_time_zone': 'Europe/Amsterdam' }),
    );

    expect(await getBusinessHours(ctx, admin)).toEqual({
      opensAt: 540,
      closesAt: 1020,
      workingDays: [1, 2, 3, 4, 5],
      timeZone: 'Europe/Amsterdam',
    });
  });

  it('are set from the form and recorded, but not when nothing changed', async () => {
    const admin = await staffActor(db, 'platform_admin');

    expect(
      await setBusinessHours(ctx, admin, {
        opensAt: '09:00',
        closesAt: '17:00',
        workingDays: ['1', '2', '3', '4', '5'],
      }),
    ).toEqual({ changed: false });
    expect(
      await setBusinessHours(ctx, admin, {
        opensAt: '08:30',
        closesAt: '16:00',
        workingDays: ['6', '1', '2'],
      }),
    ).toEqual({ changed: true });

    expect(await getBusinessHours(ctx, admin)).toMatchObject({
      opensAt: 510,
      closesAt: 960,
      workingDays: [1, 2, 6],
    });
    expect(await events()).toEqual([
      {
        action: 'sla_business_hours_changed',
        details: {
          from: { opensAt: 540, closesAt: 1020, workingDays: [1, 2, 3, 4, 5] },
          to: { opensAt: 510, closesAt: 960, workingDays: [1, 2, 6] },
        },
      },
    ]);
  });

  it('refuse a closing time before the opening time, and no working day', async () => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(
      setBusinessHours(ctx, admin, { opensAt: '17:00', closesAt: '09:00', workingDays: ['1'] }),
    ).rejects.toThrow(ZodError);
    await expect(
      setBusinessHours(ctx, admin, { opensAt: '09:00', closesAt: '17:00', workingDays: [] }),
    ).rejects.toThrow(ZodError);
    expect(await events()).toEqual([]);
  });
});

describe('the closed days', () => {
  it('are added, listed latest first and removed, each recorded', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id: christmas } = await addClosedDay(ctx, admin, {
      day: '2026-12-25',
      name: 'Christmas Day',
    });
    await addClosedDay(ctx, admin, { day: '2027-01-01', name: 'New Year’s Day' });
    await addClosedDay(ctx, admin, { day: '2026-12-26', name: 'Boxing Day' });

    const listed = await listClosedDays(ctx, admin);
    expect(listed.items.map(({ day, name }) => [day, name])).toEqual([
      ['2027-01-01', 'New Year’s Day'],
      ['2026-12-26', 'Boxing Day'],
      ['2026-12-25', 'Christmas Day'],
    ]);
    expect(listed.total).toBe(3);
    expect((await listClosedDays(ctx, admin, { sort: 'date', dir: 'asc' })).items[0]?.day).toBe(
      '2026-12-25',
    );

    expect(await removeClosedDay(ctx, admin, { closedDay: christmas })).toEqual({
      day: '2026-12-25',
      name: 'Christmas Day',
    });
    expect((await listClosedDays(ctx, admin)).total).toBe(2);
    expect((await events()).map(({ action, details }) => [action, details])).toEqual([
      ['sla_closed_day_added', { day: '2026-12-25', name: 'Christmas Day' }],
      ['sla_closed_day_added', { day: '2027-01-01', name: 'New Year’s Day' }],
      ['sla_closed_day_added', { day: '2026-12-26', name: 'Boxing Day' }],
      ['sla_closed_day_removed', { day: '2026-12-25', name: 'Christmas Day' }],
    ]);
  });

  it('refuse a day that is closed already, or that does not exist', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await addClosedDay(ctx, admin, { day: '2026-12-25', name: 'Christmas Day' });

    await expect(
      addClosedDay(ctx, admin, { day: '2026-12-25', name: 'Also Christmas' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.slas.closedDayTaken' });
    await expect(addClosedDay(ctx, admin, { day: '2026-02-30', name: 'Nope' })).rejects.toThrow(
      ZodError,
    );
  });

  it('say a removed day is not found when it is removed again', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const { id } = await addClosedDay(ctx, admin, { day: '2026-12-25', name: 'Christmas Day' });
    await removeClosedDay(ctx, admin, { closedDay: id });

    await expect(removeClosedDay(ctx, admin, { closedDay: id })).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
