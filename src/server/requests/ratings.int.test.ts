/**
 * @file Integration tests for rating a request (decision 0078): an Admin or
 * a Client rates a done request and may change the rating, each real change
 * leaving a `rating` entry that every reader sees; the same rating again
 * changes nothing; the staff on the request are told and nobody at the
 * company is; the webhooks that chose ratings hear of it; reopening keeps
 * the rating; a staff member signed in as the user rates as them; and a
 * rating is refused for a request that isn't done, an internal one, a
 * Watcher, the staff, while ratings are off and in a deactivated company.
 * Which roles may rate is also in the authorization matrix.
 */
import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { company, impersonation, queuedJob, requestEntry, requestRating } from '@/db/schema';

import {
  auditEvents,
  createCompany,
  memberActor,
  saveSettings,
  staffActor,
  storeWebhook,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { getRequest } from './detail';
import rateRequest from './ratings';
import { setRatingsEnabled } from './ratings-setting';
import changeRequestStatus from './status';
import {
  ctx,
  db,
  newsFor,
  storeAssignees,
  storedRequest,
  storeRequest,
  storeSubscribers,
} from './test-helpers';

/**
 * A request's rating entries, oldest first: the stars they replaced and gave.
 *
 * @param requestId - The request.
 * @returns Each entry's `[from, to]`.
 */
async function ratingEntriesOf(requestId: string) {
  const rows = await db
    .select({ kind: requestEntry.kind, from: requestEntry.fromValue, to: requestEntry.toValue })
    .from(requestEntry)
    .where(eq(requestEntry.requestId, requestId))
    .orderBy(asc(requestEntry.id));
  return rows.filter(({ kind }) => kind === 'rating').map(({ from, to }) => [from, to]);
}

/**
 * A request's rating as it's stored.
 *
 * @param requestId - The request.
 * @returns The row, or `undefined`.
 */
async function storedRating(requestId: string) {
  const [row] = await db.select().from(requestRating).where(eq(requestRating.requestId, requestId));
  return row;
}

/**
 * A company with a client and a done request.
 *
 * @returns The company, the client and the request.
 */
async function doneRequest() {
  const found = await createCompany(db);
  const client = await memberActor(db, found.id, 'client');
  const done = await storeRequest(found.id, { status: 'done', createdBy: client.id });
  return { company: found, client, done };
}

beforeEach(async () => {
  await saveSettings(db, { 'ratings.enabled': true });
});

describe('rateRequest', () => {
  it('rates a done request, which every reader then sees', async () => {
    const { company: found, client, done } = await doneRequest();
    const watcher = await memberActor(db, found.id, 'watcher');
    const support = await staffActor(db, 'support');

    expect(
      await rateRequest(ctx, client, {
        request: String(done.number),
        stars: 4,
        comment: '  Quick and clear.\r\n',
      }),
    ).toEqual({ changed: true });

    expect(await storedRating(done.id)).toMatchObject({
      stars: 4,
      comment: 'Quick and clear.',
      ratedById: client.id,
      signedInAs: false,
    });
    expect(await ratingEntriesOf(done.id)).toEqual([[null, '4']]);
    for (const reader of [client, watcher, support]) {
      // eslint-disable-next-line no-await-in-loop -- Three readers, one after the other.
      const detail = await getRequest(ctx, reader, String(done.number));
      expect(detail.rating).toMatchObject({ stars: 4, comment: 'Quick and clear.' });
      expect(detail.rating?.by.name).toBe(client.name);
      expect(detail.entries.some(({ kind }) => kind === 'rating')).toBe(true);
    }
  });

  it('changes the rating, and saves nothing for the same rating again', async () => {
    const { client, done } = await doneRequest();
    const admin = await memberActor(db, (await storedRequest(done.id))?.companyId ?? '', 'admin');
    await rateRequest(ctx, client, { request: done.id, stars: 2, comment: '' });

    expect(await rateRequest(ctx, client, { request: done.id, stars: 2, comment: '' })).toEqual({
      changed: false,
    });
    await rateRequest(ctx, admin, { request: done.id, stars: 5, comment: '' });
    await rateRequest(ctx, admin, { request: done.id, stars: 5, comment: 'Sorted after all.' });

    expect(await storedRating(done.id)).toMatchObject({
      stars: 5,
      comment: 'Sorted after all.',
      ratedById: admin.id,
    });
    expect(await ratingEntriesOf(done.id)).toEqual([
      [null, '2'],
      ['2', '5'],
      ['5', '5'],
    ]);
  });

  it('tells the staff on the request, never the company, and moves its last activity', async () => {
    const { company: found, client, done } = await doneRequest();
    const support = await staffActor(db, 'support');
    const manager = await staffActor(db, 'manager');
    const colleague = await memberActor(db, found.id, 'client');
    await storeAssignees(done.id, [support.id]);
    await storeSubscribers(done.id, [manager.id, colleague.id, client.id]);
    const before = await storedRequest(done.id);

    await rateRequest(ctx, client, { request: done.id, stars: 3, comment: '' });

    expect((await newsFor(support.id)).map(({ event }) => event)).toEqual(['rated']);
    expect((await newsFor(manager.id)).map(({ event }) => event)).toEqual(['rated']);
    expect(await newsFor(colleague.id)).toEqual([]);
    expect(await newsFor(client.id)).toEqual([]);
    const after = await storedRequest(done.id);
    expect(after?.lastActivityAt.getTime()).toBeGreaterThan(before?.lastActivityAt.getTime() ?? 0);
  });

  it('queues the rating for webhooks that chose ratings', async () => {
    const { client, done } = await doneRequest();
    const ratings = await storeWebhook(db, { name: 'Ratings', events: ['ratings'] });
    const statuses = await storeWebhook(db, { name: 'Statuses', events: ['status'] });
    await db.delete(queuedJob);

    await rateRequest(ctx, client, { request: done.id, stars: 5, comment: '' });

    const jobs = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'request-update'));
    const told = jobs
      .map(({ payload }) => payload as { webhookId?: string; event: string })
      .filter(({ webhookId }) => webhookId === ratings || webhookId === statuses)
      .map(({ webhookId, event }) => [webhookId === ratings ? 'ratings' : 'statuses', event]);
    expect(told).toEqual([['ratings', 'ratings']]);
  });

  it('keeps the rating when the request is reopened, and lets it change once done again', async () => {
    const { client, done } = await doneRequest();
    await rateRequest(ctx, client, { request: done.id, stars: 1, comment: '' });

    await changeRequestStatus(ctx, client, { request: done.id, status: 'open' });
    expect((await getRequest(ctx, client, done.id)).rating?.stars).toBe(1);
    await expect(
      rateRequest(ctx, client, { request: done.id, stars: 4, comment: '' }),
    ).rejects.toMatchObject({ code: 'conflict', key: 'errors.ratings.notDone' });

    await changeRequestStatus(ctx, client, { request: done.id, status: 'done' });
    await rateRequest(ctx, client, { request: done.id, stars: 4, comment: '' });
    expect((await storedRating(done.id))?.stars).toBe(4);
  });

  it('records the staff member signed in as the user who rates', async () => {
    const { client, done } = await doneRequest();
    const admin = await staffActor(db, 'platform_admin');
    const endsAt = new Date(Date.now() + 30 * 60_000);
    await db.insert(impersonation).values({
      staffUserId: admin.id,
      userId: client.id,
      returnTo: '/dashboard',
      expiresAt: endsAt,
    });
    const signedIn: Actor = {
      ...client,
      signedInAs: {
        staffId: admin.id,
        staffName: admin.name,
        endsAt,
        returnTo: '/dashboard',
        staffPermissions: ['users:view', 'users:manage', 'audit:view'],
      },
    };

    await rateRequest(ctx, signedIn, { request: done.id, stars: 5, comment: '' });

    expect(await storedRating(done.id)).toMatchObject({
      ratedById: client.id,
      signedInAs: true,
      signedInAsStaffId: admin.id,
    });
  });

  it('refuses a request that isn’t done, an internal one, a Watcher and the staff', async () => {
    const { company: found, client } = await doneRequest();
    const open = await storeRequest(found.id, { status: 'in_progress' });
    const cancelled = await storeRequest(found.id, { status: 'cancelled' });
    const done = await storeRequest(found.id, { status: 'done' });
    const internal = await storeRequest(null, { status: 'done' });
    const watcher = await memberActor(db, found.id, 'watcher');
    const support = await staffActor(db, 'support');

    for (const request of [open, cancelled]) {
      // eslint-disable-next-line no-await-in-loop -- Each refusal on its own, one after the other.
      await expect(
        rateRequest(ctx, client, { request: request.id, stars: 3, comment: '' }),
      ).rejects.toMatchObject({ code: 'conflict', key: 'errors.ratings.notDone' });
    }
    await expect(
      rateRequest(ctx, watcher, { request: done.id, stars: 3, comment: '' }),
    ).rejects.toMatchObject({ code: 'forbidden' });
    for (const request of [done, internal]) {
      // eslint-disable-next-line no-await-in-loop -- See above.
      await expect(
        rateRequest(ctx, support, { request: request.id, stars: 3, comment: '' }),
      ).rejects.toMatchObject({ code: 'forbidden' });
    }
    expect(await storedRating(done.id)).toBeUndefined();
  });

  it('refuses stars that aren’t one to five, and a comment that’s too long', async () => {
    const { client, done } = await doneRequest();

    for (const stars of [0, 6, 2.5, Number.NaN]) {
      // eslint-disable-next-line no-await-in-loop -- Each value on its own, one after the other.
      await expect(
        rateRequest(ctx, client, { request: done.id, stars, comment: '' }),
      ).rejects.toMatchObject({ code: 'invalid', key: 'errors.ratings.stars' });
    }
    await expect(
      rateRequest(ctx, client, { request: done.id, stars: 3, comment: 'x'.repeat(1001) }),
    ).rejects.toThrow();
    expect(await storedRating(done.id)).toBeUndefined();
  });

  it('refuses ratings while they’re off, and hides the stored one', async () => {
    const { client, done } = await doneRequest();
    await rateRequest(ctx, client, { request: done.id, stars: 3, comment: '' });
    await saveSettings(db, { 'ratings.enabled': false });

    await expect(
      rateRequest(ctx, client, { request: done.id, stars: 4, comment: '' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.ratings.off' });
    const detail = await getRequest(ctx, client, done.id);
    expect(detail).toMatchObject({ ratingsOn: false, rating: null });
    expect((await storedRating(done.id))?.stars).toBe(3);
  });

  it('refuses a deactivated company’s request, which its people no longer read', async () => {
    const { company: found, client, done } = await doneRequest();
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, found.id));

    await expect(
      rateRequest(ctx, client, { request: done.id, stars: 3, comment: '' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await storedRating(done.id)).toBeUndefined();
  });
});

describe('setRatingsEnabled', () => {
  it('turns ratings on and off for staff Admins, in the audit log', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const manager = await staffActor(db, 'manager');
    await saveSettings(db, { 'ratings.enabled': false });

    await expect(setRatingsEnabled(ctx, manager, true)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(await setRatingsEnabled(ctx, admin, true)).toEqual({ changed: true });
    expect(await setRatingsEnabled(ctx, admin, true)).toEqual({ changed: false });
    expect(
      await auditEvents(db, { action: 'ratings_settings_changed', actorUserId: admin.id }),
    ).toHaveLength(1);
  });
});
