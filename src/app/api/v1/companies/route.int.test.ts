/**
 * @file Integration tests for reading companies, time and reserved hours
 * through the API (decision 0081): the staff see every company and their
 * details of time and bundles, someone at a company only their companies
 * and what the company sees, and nothing about time while logging time is
 * turned off.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { companyHoursSchema, companyListSchema, requestTimeSchema } from '@/server/api';

import {
  createCompany,
  enableTwoFactor,
  memberActor,
  saveSettings,
  staffActor,
  storeBundle,
  storeRequest,
  storeTime,
} from '../../../../../tests/integration/helpers';
import { call, db, routeContext, tokenFor } from '../_lib/test-helpers';
import { GET as getRequestTime } from '../requests/[ref]/time/route';
import { GET as getHours } from './[company]/hours/route';
import { GET as getCompanies } from './route';

vi.mock('server-only', () => ({}));
// The test database in place of the app's.
vi.mock('@/server/app-context', async () => ({
  default: (await import('../_lib/test-helpers')).ctx,
}));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  /** Outside Next.js, there's no request to wait for. */
  connection: vi.fn(async () => {}),
}));

/**
 * A company with a bundle, a request with an hour logged on it, its Admin
 * (with MFA) and a Client, a Support staff member, and another company.
 *
 * @returns What the tests use.
 */
async function world() {
  const company = await createCompany(db, { name: 'Adiutor Tests' });
  const other = await createCompany(db, { name: 'Adiutor Tests Other' });
  const admin = await memberActor(db, company.id, 'admin');
  await enableTwoFactor(db, admin.id);
  const client = await memberActor(db, company.id, 'client');
  const support = await staffActor(db, 'support');
  await storeBundle(db, company.id, { note: 'For the staff only.' });
  const stored = await storeRequest(db, company.id);
  await storeTime(db, stored.id, support.id);
  return {
    company,
    other,
    stored,
    adminToken: await tokenFor(admin.id),
    clientToken: await tokenFor(client.id),
    staffToken: await tokenFor(support.id),
  };
}

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true, 'hours.enabled': true });
});

describe('GET /api/v1/companies', () => {
  it('lists every company for the staff and their own for someone at one', async () => {
    const { company, other, clientToken, staffToken } = await world();

    const forClient = companyListSchema.parse(
      await (await getCompanies(call('/api/v1/companies', clientToken), routeContext({}))).json(),
    );
    const forStaff = companyListSchema.parse(
      await (
        await getCompanies(call('/api/v1/companies?pageSize=100', staffToken), routeContext({}))
      ).json(),
    );

    expect(forClient.data).toEqual([
      { id: company.id, name: 'Adiutor Tests', slug: company.slug, deactivated: false },
    ]);
    expect(forStaff.data.map(({ id }) => id)).toEqual(
      expect.arrayContaining([company.id, other.id]),
    );
  });
});

describe('GET /api/v1/requests/{ref}/time', () => {
  it('gives the staff their details, a company what it sees, and nothing while time is off', async () => {
    const { stored, clientToken, staffToken } = await world();
    const ref = String(stored.number);

    const forStaff = requestTimeSchema.parse(
      await (
        await getRequestTime(
          call(`/api/v1/requests/${ref}/time`, staffToken),
          routeContext({ ref }),
        )
      ).json(),
    );
    const forClient = requestTimeSchema.parse(
      await (
        await getRequestTime(
          call(`/api/v1/requests/${ref}/time`, clientToken),
          routeContext({ ref }),
        )
      ).json(),
    );
    await saveSettings(db, { 'hours.enabled': false });
    const whileOff = requestTimeSchema.parse(
      await (
        await getRequestTime(
          call(`/api/v1/requests/${ref}/time`, staffToken),
          routeContext({ ref }),
        )
      ).json(),
    );

    expect(forStaff.data).toMatchObject({
      audience: 'staff',
      countedMinutes: 60,
      totalMinutes: 60,
      entries: [{ minutes: 60, roundedMinutes: 60, shown: expect.any(Boolean) }],
    });
    expect(forClient.data).toMatchObject({ audience: 'company', countedMinutes: 60 });
    expect(forClient.data?.entries[0]).not.toHaveProperty('roundedMinutes');
    expect(whileOff.data).toBeNull();
  });
});

describe('GET /api/v1/companies/{company}/hours', () => {
  it('gives the staff the notes, the company’s Admin the rest, and a Client nothing', async () => {
    const { company, adminToken, clientToken, staffToken } = await world();
    const path = `/api/v1/companies/${company.id}/hours`;
    const params = routeContext({ company: company.id });

    const forStaff = companyHoursSchema.parse(
      await (await getHours(call(path, staffToken), params)).json(),
    );
    const forAdmin = companyHoursSchema.parse(
      await (await getHours(call(path, adminToken), params)).json(),
    );
    const forClient = await getHours(call(path, clientToken), params);

    expect(forStaff.data.bundles).toMatchObject([{ minutes: 600, note: 'For the staff only.' }]);
    expect(forAdmin.data.audience).toBe('company');
    expect(forAdmin.data.bundles[0]).not.toHaveProperty('note');
    expect(forAdmin.data.months.every(({ notCountedMinutes }) => notCountedMinutes === null)).toBe(
      true,
    );
    expect([403, 404]).toContain(forClient.status);
  });
});
