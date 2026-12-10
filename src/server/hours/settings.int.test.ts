/**
 * @file Integration tests for the settings of logged time and reserved hours
 * (decisions 0066 and 0068): off, to the minute and low below 2 hours to
 * begin with, set from the form and recorded in the audit log, and a
 * rounding that isn't offered or a low limit out of range refused. Which
 * roles may set them is in the authorization matrix.
 */
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { auditEvents, setupTestContext, staffActor } from '../../../tests/integration/helpers';
import {
  assertHoursOn,
  getHoursSettings,
  type HoursSettingsInput,
  readHoursSettings,
  setHoursSettings,
} from './settings';

const { ctx, db } = setupTestContext();

/**
 * The form's fields: off, to the minute and low below 2 hours, with what differs.
 *
 * @param input - What differs.
 * @returns The fields.
 */
const form = (input: Partial<HoursSettingsInput> = {}): HoursSettingsInput => ({
  enabled: false,
  rounding: '1',
  lowHours: '2',
  lowMinutes: '',
  ...input,
});

describe('the settings of logged time and reserved hours', () => {
  it('are off, to the minute and low below 2 hours to begin with', async () => {
    const admin = await staffActor(db, 'platform_admin');

    expect(await getHoursSettings(ctx, admin)).toEqual({
      enabled: false,
      rounding: 1,
      lowMinutes: 120,
    });
    expect(() => assertHoursOn({ enabled: false, rounding: 1, lowMinutes: 120 })).toThrow(
      expect.objectContaining({ code: 'invalid', key: 'errors.time.off' }),
    );
  });

  it('are set from the form and recorded, but not when nothing changed', async () => {
    const admin = await staffActor(db, 'platform_admin');

    expect(await setHoursSettings(ctx, admin, form())).toEqual({ changed: false });
    expect(await setHoursSettings(ctx, admin, form({ enabled: true, rounding: '15' }))).toEqual({
      changed: true,
    });
    expect(
      await setHoursSettings(
        ctx,
        admin,
        form({ enabled: false, rounding: '15', lowHours: '', lowMinutes: '45' }),
      ),
    ).toEqual({ changed: true });

    expect(await readHoursSettings(db)).toEqual({ enabled: false, rounding: 15, lowMinutes: 45 });
    expect(await auditEvents(db, { fields: ['action', 'actorUserId', 'details'] })).toEqual([
      {
        action: 'hours_settings_changed',
        actorUserId: admin.id,
        details: {
          from: { enabled: false, rounding: 1, lowMinutes: 120 },
          to: { enabled: true, rounding: 15, lowMinutes: 120 },
        },
      },
      {
        action: 'hours_settings_changed',
        actorUserId: admin.id,
        details: {
          from: { enabled: true, rounding: 15, lowMinutes: 120 },
          to: { enabled: false, rounding: 15, lowMinutes: 45 },
        },
      },
    ]);
  });

  it.each(['0', '7', '60', '', 'quarter'])('refuses the rounding "%s"', async (rounding) => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(
      setHoursSettings(ctx, admin, form({ enabled: true, rounding })),
    ).rejects.toBeInstanceOf(ZodError);
    expect(await readHoursSettings(db)).toEqual({ enabled: false, rounding: 1, lowMinutes: 120 });
  });

  it.each([
    ['', ''],
    ['0', '0'],
    ['1000', ''],
    ['999', '1'],
    ['', '60'],
    ['two', ''],
  ])('refuses the low limit "%s h %s min"', async (lowHours, lowMinutes) => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(
      setHoursSettings(ctx, admin, form({ enabled: true, lowHours, lowMinutes })),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.hours.lowLimit' });
    expect(await readHoursSettings(db)).toEqual({ enabled: false, rounding: 1, lowMinutes: 120 });
  });
});
