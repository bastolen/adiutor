/**
 * @file Integration tests for the settings of logged time (decision 0066):
 * off and to the minute to begin with, set from the form and recorded in the
 * audit log, and a rounding that isn't offered refused. Which roles may set
 * them is in the authorization matrix.
 */
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { auditEvents, setupTestContext, staffActor } from '../../../tests/integration/helpers';
import { assertHoursOn, getHoursSettings, readHoursSettings, setHoursSettings } from './settings';

const { ctx, db } = setupTestContext();

describe('the settings of logged time', () => {
  it('are off and to the minute to begin with', async () => {
    const admin = await staffActor(db, 'platform_admin');

    expect(await getHoursSettings(ctx, admin)).toEqual({ enabled: false, rounding: 1 });
    expect(() => assertHoursOn({ enabled: false, rounding: 1 })).toThrow(
      expect.objectContaining({ code: 'invalid', key: 'errors.time.off' }),
    );
  });

  it('are set from the form and recorded, but not when nothing changed', async () => {
    const admin = await staffActor(db, 'platform_admin');

    expect(await setHoursSettings(ctx, admin, { enabled: false, rounding: '1' })).toEqual({
      changed: false,
    });
    expect(await setHoursSettings(ctx, admin, { enabled: true, rounding: '15' })).toEqual({
      changed: true,
    });
    expect(await setHoursSettings(ctx, admin, { enabled: false, rounding: '15' })).toEqual({
      changed: true,
    });

    expect(await readHoursSettings(db)).toEqual({ enabled: false, rounding: 15 });
    expect(await auditEvents(db, { fields: ['action', 'actorUserId', 'details'] })).toEqual([
      {
        action: 'hours_settings_changed',
        actorUserId: admin.id,
        details: { from: { enabled: false, rounding: 1 }, to: { enabled: true, rounding: 15 } },
      },
      {
        action: 'hours_settings_changed',
        actorUserId: admin.id,
        details: { from: { enabled: true, rounding: 15 }, to: { enabled: false, rounding: 15 } },
      },
    ]);
  });

  it.each(['0', '7', '60', '', 'quarter'])('refuses the rounding "%s"', async (rounding) => {
    const admin = await staffActor(db, 'platform_admin');

    await expect(setHoursSettings(ctx, admin, { enabled: true, rounding })).rejects.toBeInstanceOf(
      ZodError,
    );
    expect(await readHoursSettings(db)).toEqual({ enabled: false, rounding: 1 });
  });
});
