/**
 * @file Integration tests for the ratings in the Requests report (decision
 * 0079): the average and count per month (by when a rating was last given,
 * in the default time zone) and per type, the latest ratings with their
 * comments and who gave them, narrowing to a company or a type, and nothing
 * while ratings are off.
 */
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requestRating, user } from '@/db/schema';

import {
  createCompany,
  memberActor,
  saveSettings,
  setupTestContext,
  staffActor,
  storeRequest,
} from '../../../tests/integration/helpers';
import { getRequestsReport } from './requests';

const { ctx, db } = setupTestContext();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
  await saveSettings(db, {
    'staff.default_time_zone': 'Europe/Amsterdam',
    'ratings.enabled': true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Stores a done request with a rating, given at a moment.
 *
 * @param companyId - The request's company.
 * @param values - The rating.
 * @param values.stars - Its stars.
 * @param values.at - When it was given, as an ISO time.
 * @param values.by - Who gave it.
 * @param values.type - The request's type.
 * @param values.comment - Its comment.
 * @returns The request.
 */
async function storeRated(
  companyId: string,
  {
    stars,
    at,
    by,
    type = 'bug',
    comment = null,
  }: { stars: number; at: string; by: string; type?: string; comment?: string | null },
) {
  const rated = await storeRequest(db, companyId, { status: 'done', type, title: `Rated ${at}` });
  await db.insert(requestRating).values({
    requestId: rated.id,
    stars,
    comment,
    ratedById: by,
    ratedAt: new Date(at),
  });
  return rated;
}

describe('the ratings in the Requests report', () => {
  it('averages them per month and type, and lists the latest with their comments', async () => {
    const alpha = await createCompany(db, { name: 'Adiutor Tests Alpha' });
    const beta = await createCompany(db, { name: 'Adiutor Tests Beta' });
    const casey = await memberActor(db, alpha.id, 'client');
    await db.update(user).set({ name: 'Casey Client' }).where(eq(user.id, casey.id));
    const pat = await memberActor(db, beta.id, 'admin');
    const staff = await staffActor(db, 'manager');
    await storeRated(alpha.id, { stars: 5, at: '2026-12-02T10:00:00Z', by: casey.id });
    await storeRated(alpha.id, {
      stars: 4,
      at: '2026-12-08T10:00:00Z',
      by: casey.id,
      type: 'support',
      comment: 'Quick and clear.',
    });
    // Midnight in Amsterdam: December, not November.
    await storeRated(beta.id, { stars: 2, at: '2026-11-30T23:30:00Z', by: pat.id });
    await storeRated(beta.id, { stars: 3, at: '2026-10-15T10:00:00Z', by: pat.id });
    // Before the report's 12 months: left out.
    await storeRated(beta.id, { stars: 1, at: '2025-11-15T10:00:00Z', by: pat.id });
    // Their account is gone: their company names them.
    await db
      .update(requestRating)
      .set({ ratedById: null })
      .where(eq(requestRating.ratedById, pat.id));

    const report = await getRequestsReport(ctx, staff);
    const { ratings } = report;

    expect(ratings?.months.slice(0, 3)).toEqual([
      { month: '2026-12', average: 11 / 3, count: 3 },
      { month: '2026-11', average: null, count: 0 },
      { month: '2026-10', average: 3, count: 1 },
    ]);
    expect(ratings?.months).toHaveLength(12);
    expect(ratings?.types).toEqual([
      { key: 'bug', name: 'Bug', average: 10 / 3, count: 3 },
      { key: 'support', name: 'Support', average: 4, count: 1 },
    ]);
    expect(
      ratings?.latest.map(({ stars, comment, by, companyName }) => [
        stars,
        comment,
        by,
        companyName,
      ]),
    ).toEqual([
      [4, 'Quick and clear.', 'Casey Client', 'Adiutor Tests Alpha'],
      [5, null, 'Casey Client', 'Adiutor Tests Alpha'],
      [2, null, 'Adiutor Tests Beta', 'Adiutor Tests Beta'],
      [3, null, 'Adiutor Tests Beta', 'Adiutor Tests Beta'],
    ]);
    expect(ratings?.latest[0]?.reference).toMatch(/^AD-\d+$/);
  });

  it('narrows them to a company or a type, as the rest of the report', async () => {
    const alpha = await createCompany(db, { name: 'Adiutor Tests Alpha' });
    const beta = await createCompany(db, { name: 'Adiutor Tests Beta' });
    const casey = await memberActor(db, alpha.id, 'client');
    const pat = await memberActor(db, beta.id, 'client');
    const staff = await staffActor(db, 'manager');
    await storeRated(alpha.id, { stars: 5, at: '2026-12-02T10:00:00Z', by: casey.id });
    await storeRated(beta.id, {
      stars: 1,
      at: '2026-12-03T10:00:00Z',
      by: pat.id,
      type: 'support',
    });

    const forAlpha = await getRequestsReport(ctx, staff, { company: alpha.slug });
    const forSupport = await getRequestsReport(ctx, staff, { type: 'support' });

    expect(forAlpha.ratings?.months[0]).toEqual({ month: '2026-12', average: 5, count: 1 });
    expect(forAlpha.ratings?.latest).toHaveLength(1);
    expect(forSupport.ratings?.months[0]).toEqual({ month: '2026-12', average: 1, count: 1 });
    expect(forSupport.ratings?.types.map(({ key }) => key)).toEqual(['support']);
  });

  it('has none while ratings are off', async () => {
    const alpha = await createCompany(db);
    const casey = await memberActor(db, alpha.id, 'client');
    await storeRated(alpha.id, { stars: 5, at: '2026-12-02T10:00:00Z', by: casey.id });
    await saveSettings(db, { 'ratings.enabled': false });

    const report = await getRequestsReport(ctx, await staffActor(db, 'manager'));

    expect(report.ratings).toBeNull();
  });
});
