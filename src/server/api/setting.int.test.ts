/**
 * @file Integration tests for the API's setting (decision 0081): only staff
 * Admins turn access tokens on or off, each change is in the audit log, and
 * it's off until they do. Which roles may change it is also in the
 * authorization matrix.
 */
import { describe, expect, it } from 'vitest';

import { auditEvents, saveSettings, staffActor } from '../../../tests/integration/helpers';
import { getApiEnabled, readApiEnabled, setApiEnabled } from './setting';
import { ctx, db } from './test-helpers';

describe('setApiEnabled', () => {
  it('turns the API on and off for staff Admins, in the audit log', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const manager = await staffActor(db, 'manager');
    await saveSettings(db, { 'api.enabled': false });

    await expect(setApiEnabled(ctx, manager, true)).rejects.toMatchObject({ code: 'forbidden' });
    expect(await setApiEnabled(ctx, admin, true)).toEqual({ changed: true });
    expect(await setApiEnabled(ctx, admin, true)).toEqual({ changed: false });
    expect(await readApiEnabled(db)).toBe(true);
    expect(await getApiEnabled(ctx, admin)).toBe(true);
    expect(await setApiEnabled(ctx, admin, false)).toEqual({ changed: true });
    expect(
      await auditEvents(db, { action: 'api_settings_changed', actorUserId: admin.id }),
    ).toHaveLength(2);
  });
});
