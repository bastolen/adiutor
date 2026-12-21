/**
 * @file Integration tests for whether someone gets the Reports section of
 * the menu and its dashboard tile (`showsReports`, decision 0101): the staff
 * once there is a request, or, while logging time is on, reserved hours or
 * logged time; company users never.
 */
import { describe, expect, it } from 'vitest';

import { hoursBundle, requestTime } from '@/db/schema';
import { PLATFORM_ROLES } from '@/lib/authz/roles';

import {
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
  storeBundle,
  storeRequest,
  storeTime,
} from '../../../tests/integration/helpers';
import { hasHoursToReport } from '../hours';
import showsReports from './navigation';

const { ctx, db } = setupTestContext();

describe('showsReports', () => {
  it.each(PLATFORM_ROLES)(
    'shows the section to a staff %s once there is a request',
    async (role) => {
      const staff = await staffActor(db, role);
      await createCompany(db);
      expect(await showsReports(ctx, staff)).toBe(false);

      await storeRequest(db, null);
      expect(await showsReports(ctx, staff)).toBe(true);
    },
  );

  it('never shows it to company users', async () => {
    const company = await createCompany(db);
    await storeRequest(db, company.id);
    await storeBundle(db, company.id);
    await saveSettings(db, { 'hours.enabled': true });

    expect(await showsReports(ctx, await memberActor(db, company.id, 'admin'))).toBe(false);
  });

  it('shows it for reserved hours alone, only while logging time is on and until they’re removed', async () => {
    const company = await createCompany(db);
    const finance = await staffActor(db, 'finance');
    await storeBundle(db, company.id);
    expect(await showsReports(ctx, finance)).toBe(false);

    await saveSettings(db, { 'hours.enabled': true });
    expect(await showsReports(ctx, finance)).toBe(true);

    await db.update(hoursBundle).set({ removedAt: new Date() });
    expect(await showsReports(ctx, finance)).toBe(false);
  });
});

describe('hasHoursToReport', () => {
  it('counts logged time that isn’t removed', async () => {
    await saveSettings(db, { 'hours.enabled': true });
    const support = await staffActor(db, 'support');
    const stored = await storeRequest(db, null);
    expect(await hasHoursToReport(ctx, support)).toBe(false);

    await storeTime(db, stored.id, support.id);
    expect(await hasHoursToReport(ctx, support)).toBe(true);

    await db.update(requestTime).set({ removedAt: new Date() });
    expect(await hasHoursToReport(ctx, support)).toBe(false);
  });
});
