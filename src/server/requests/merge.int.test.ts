/**
 * @file Integration tests for merging a duplicate into the request it
 * repeats (decision 0077): the duplicate is cancelled with a pointer to the
 * original and a line in both histories, its people are subscribed to the
 * original, its people are told by one email that it was merged and nobody on
 * the original is emailed, the webhooks hear of the status change and the
 * merge, Reports count it as cancelled, reopening ends the merge, and a merge
 * is refused for the request itself, another company's request, a closed
 * duplicate and an original that was merged itself. Which roles may do it is
 * in the authorization matrix.
 */
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { queuedJob, request, requestEntry, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import {
  atTheSameMoment,
  createCompany,
  memberActor,
  staffActor,
  storeWebhook,
} from '../../../tests/integration/helpers';
import { getRequestsReport } from '../reports';
import { unassignFrom } from './assignees';
import { getRequest } from './detail';
import mergeRequest from './merge';
import { loadPeopleOn } from './participants';
import replyToRequest from './reply';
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
 * A request's merge entries, oldest first: the other request's number and the side.
 *
 * @param requestId - The request.
 * @returns Each entry.
 */
async function mergeEntriesOf(requestId: string) {
  const rows = await db
    .select({ number: request.number, side: requestEntry.toValue })
    .from(requestEntry)
    .leftJoin(request, eq(request.id, requestEntry.relatedRequestId))
    .where(eq(requestEntry.requestId, requestId))
    .orderBy(asc(requestEntry.id));
  return rows.filter(({ number }) => number !== null).map(({ number, side }) => [number, side]);
}

/**
 * This month's cancelled requests in the Requests report, as the staff see it.
 *
 * @returns The count.
 */
async function cancelledThisMonth(): Promise<number> {
  const report = await getRequestsReport(ctx, await staffActor(db, 'support'));
  return firstRow(report.months, 'this month').cancelled;
}

describe('mergeRequest', () => {
  it('cancels the duplicate with a pointer to the original and a line in both histories', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const original = await storeRequest(company.id, { status: 'done' });
    const duplicate = await storeRequest(company.id, { status: 'in_progress' });
    const cancelledBefore = await cancelledThisMonth();

    expect(
      await mergeRequest(ctx, support, {
        request: String(duplicate.number),
        into: `AD-${String(original.number)}`,
      }),
    ).toEqual({ number: original.number });

    const merged = await storedRequest(duplicate.id);
    expect(merged).toMatchObject({ status: 'cancelled', mergedIntoId: original.id });
    // The original keeps its status; its last activity moves.
    const kept = await storedRequest(original.id);
    expect(kept?.status).toBe('done');
    expect(kept?.lastActivityAt.getTime()).toBeGreaterThan(original.lastActivityAt.getTime());
    expect(await mergeEntriesOf(duplicate.id)).toEqual([[original.number, 'into']]);
    expect(await mergeEntriesOf(original.id)).toEqual([[duplicate.number, 'from']]);
    // An ordinary cancel, which Reports count.
    expect(await cancelledThisMonth()).toBe(cancelledBefore + 1);

    // Everyone who reads the duplicate sees where it went, the company too.
    const admin = await memberActor(db, company.id, 'admin');
    const detail = await getRequest(ctx, admin, String(duplicate.number));
    expect(detail.mergedInto).toEqual({ number: original.number, title: original.title });
    const entries = detail.entries.filter(({ kind }) => kind === 'merge');
    expect(entries).toEqual([
      expect.objectContaining({
        related: { number: original.number, title: original.title },
      }),
    ]);
    expect((await getRequest(ctx, admin, String(original.number))).mergedInto).toBeNull();
  });

  it('subscribes the duplicate’s people to the original and tells only them, by one email', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const assignee = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    const onOriginal = await memberActor(db, company.id, 'client');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    await storeAssignees(duplicate.id, [assignee.id]);
    await storeSubscribers(duplicate.id, [client.id, support.id]);
    await storeSubscribers(original.id, [onOriginal.id]);
    await db.delete(queuedJob);

    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    expect((await loadPeopleOn(db, original)).toSorted()).toEqual(
      [onOriginal.id, assignee.id, client.id, support.id].toSorted(),
    );
    const [mergeEntry] = await db
      .select({ id: requestEntry.id })
      .from(requestEntry)
      .where(eq(requestEntry.requestId, duplicate.id))
      .orderBy(asc(requestEntry.id))
      .then((rows) => rows.slice(-1));
    for (const person of [assignee, client]) {
      // eslint-disable-next-line no-await-in-loop -- two people, checked one after the other
      expect(await newsFor(person.id)).toEqual([
        expect.objectContaining({ event: 'merged', entryId: mergeEntry?.id }),
      ]);
    }
    // Not whoever merged it, and nobody on the original.
    expect(await newsFor(support.id)).toEqual([]);
    expect(await newsFor(onOriginal.id)).toEqual([]);
  });

  it('locks the duplicate’s people first, so a role change that takes one off requests takes turns', async () => {
    const company = await createCompany(db);
    const manager = await staffActor(db, 'manager');
    const support = await staffActor(db, 'support');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    await storeAssignees(duplicate.id, [support.id]);

    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        // A role change, as `setStaffRole` makes it: the person's row first, ...
        await tx.select({ id: user.id }).from(user).where(eq(user.id, support.id)).for('update');
        await tx.update(user).set({ platformRole: 'finance' }).where(eq(user.id, support.id));
      },
      () => mergeRequest(ctx, manager, { request: duplicate.id, into: String(original.number) }),
      // ... then their places on requests, while the merge waits for it. Had the merge taken the
      // person's row only to subscribe them to the original, after both requests', the two would
      // deadlock here.
      async (tx) => {
        await unassignFrom(tx, support.id);
      },
    );

    // The role change took them off the duplicate, so the merge carries nobody over.
    expect(second).toEqual({ status: 'fulfilled', value: { number: original.number } });
    expect(await loadPeopleOn(db, original)).toEqual([]);
    expect((await storedRequest(duplicate.id))?.mergedIntoId).toBe(original.id);
  });

  it('queues the status change and the merge for webhooks that chose them', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    const links = await storeWebhook(db, { name: 'Links', events: ['links'] });
    const statuses = await storeWebhook(db, { name: 'Statuses', events: ['status'] });
    await db.delete(queuedJob);

    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    const jobs = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'request-update'));
    const told = jobs
      .map(({ payload }) => payload as { webhookId?: string; requestId: string; event: string })
      .filter(({ webhookId }) => webhookId === links || webhookId === statuses)
      .map(({ webhookId, requestId, event }) => [
        webhookId === links ? 'links' : 'statuses',
        requestId === duplicate.id ? 'duplicate' : 'original',
        event,
      ]);
    expect(told.toSorted()).toEqual(
      [
        ['links', 'duplicate', 'links'],
        ['links', 'original', 'links'],
        ['statuses', 'duplicate', 'status'],
      ].toSorted(),
    );
  });

  it('ends the merge when the duplicate is reopened, keeping it in the history', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    await changeRequestStatus(ctx, support, { request: duplicate.id, status: 'open' });

    expect(await storedRequest(duplicate.id)).toMatchObject({ status: 'open', mergedIntoId: null });
    expect(await mergeEntriesOf(duplicate.id)).toEqual([[original.number, 'into']]);
    // It may be merged again.
    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });
    expect((await storedRequest(duplicate.id))?.mergedIntoId).toBe(original.id);
  });

  it('moves the requests merged into a duplicate on to the original, so none points on', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    const earlier = await storeRequest(company.id);
    await mergeRequest(ctx, support, { request: earlier.id, into: String(duplicate.number) });

    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    expect((await storedRequest(earlier.id))?.mergedIntoId).toBe(original.id);
    expect((await storedRequest(duplicate.id))?.mergedIntoId).toBe(original.id);
    // Its history keeps where it was merged.
    expect(await mergeEntriesOf(earlier.id)).toEqual([[duplicate.number, 'into']]);
  });

  it('leaves deactivated people, and people who can’t read the original, off it', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const gone = await memberActor(db, company.id, 'client');
    const other = await createCompany(db);
    const outsider = await memberActor(db, other.id, 'client');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    await storeSubscribers(duplicate.id, [gone.id, outsider.id]);
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, gone.id));

    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    expect(await loadPeopleOn(db, original)).toEqual([]);
  });

  it('keeps a duplicate merged when the company replies to it', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    await replyToRequest(ctx, client, { request: duplicate.id, body: 'It still jams.' });

    expect(await storedRequest(duplicate.id)).toMatchObject({
      status: 'cancelled',
      mergedIntoId: original.id,
    });
  });

  it('refuses the request itself, another company’s, a closed duplicate and a merged original', async () => {
    const company = await createCompany(db);
    const other = await createCompany(db);
    const support = await staffActor(db, 'support');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);
    const elsewhere = await storeRequest(other.id);
    const internal = await storeRequest(null);
    const done = await storeRequest(company.id, { status: 'done' });
    const merged = await storeRequest(company.id);
    await mergeRequest(ctx, support, { request: merged.id, into: String(original.number) });

    /**
     * Merges one request into another, to be refused.
     *
     * @param from - The duplicate.
     * @param from.id - Its ID.
     * @param into - The original.
     * @param into.number - Its number.
     * @returns The merge.
     */
    const refusal = (from: { id: string }, into: { number: number }) =>
      mergeRequest(ctx, support, { request: from.id, into: String(into.number) });
    await expect(refusal(duplicate, duplicate)).rejects.toMatchObject({
      key: 'errors.merge.self',
    });
    await expect(refusal(duplicate, elsewhere)).rejects.toMatchObject({
      key: 'errors.merge.otherCompany',
    });
    await expect(refusal(duplicate, internal)).rejects.toMatchObject({
      key: 'errors.merge.otherCompany',
    });
    await expect(refusal(done, original)).rejects.toMatchObject({ key: 'errors.merge.closed' });
    await expect(refusal(duplicate, merged)).rejects.toMatchObject({ key: 'errors.merge.target' });
    await expect(
      mergeRequest(ctx, support, { request: duplicate.id, into: '999999' }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.merge.unknown' });
    expect(await storedRequest(duplicate.id)).toMatchObject({ status: 'open', mergedIntoId: null });
    expect(
      await db
        .select({ id: requestEntry.id })
        .from(requestEntry)
        .where(eq(requestEntry.requestId, duplicate.id)),
    ).toEqual([]);
  });

  it('merges an internal request into an internal one', async () => {
    const support = await staffActor(db, 'support');
    const original = await storeRequest(null);
    const duplicate = await storeRequest(null);

    await mergeRequest(ctx, support, { request: duplicate.id, into: String(original.number) });

    expect(await storedRequest(duplicate.id)).toMatchObject({
      status: 'cancelled',
      mergedIntoId: original.id,
    });
  });

  it('refuses a company Admin', async () => {
    const company = await createCompany(db);
    const admin = await memberActor(db, company.id, 'admin');
    const original = await storeRequest(company.id);
    const duplicate = await storeRequest(company.id);

    await expect(
      mergeRequest(ctx, admin, { request: duplicate.id, into: String(original.number) }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});
