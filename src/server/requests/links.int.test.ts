/**
 * @file Integration tests for related requests (decision 0077): linking two
 * requests stores one row per pair and a line in both histories, linking
 * twice or unlinking what isn't linked changes nothing, a request holds at
 * most `MAX_LINKS_PER_REQUEST` links, the other request is found by its
 * number as the staff type it, only the staff read links, nothing moves
 * either request's last activity, and each link made or removed is news for
 * the webhooks that chose links. Which roles may do it is in the
 * authorization matrix.
 */
import { asc, eq, or } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import {
  company as companyTable,
  queuedJob,
  request,
  requestEntry,
  requestLink,
} from '@/db/schema';
import { MAX_LINKS_PER_REQUEST } from '@/lib/input-rules';
import { linkPair } from '@/lib/requests';

import {
  createCompany,
  memberActor,
  minutesAgo,
  staffActor,
  storeWebhook,
} from '../../../tests/integration/helpers';
import { getRequest } from './detail';
import { linkedRequests, linkRequests, unlinkRequests } from './links';
import { ctx, db, storedRequest, storeRequest } from './test-helpers';

/**
 * A request's link entries, oldest first: the other request's number and the change.
 *
 * @param requestId - The request.
 * @returns Each entry.
 */
async function linkEntriesOf(requestId: string) {
  const rows = await db
    .select({ number: request.number, change: requestEntry.toValue, side: requestEntry.authorSide })
    .from(requestEntry)
    .leftJoin(request, eq(request.id, requestEntry.relatedRequestId))
    .where(eq(requestEntry.requestId, requestId))
    .orderBy(asc(requestEntry.id));
  return rows.map(({ number, change, side }) => [number, change, side]);
}

/**
 * The rows of `request_link` a request is in.
 *
 * @param requestId - The request.
 * @returns The rows.
 */
async function linkRowsOf(requestId: string) {
  return db
    .select()
    .from(requestLink)
    .where(or(eq(requestLink.requestId, requestId), eq(requestLink.otherRequestId, requestId)));
}

describe('linkRequests', () => {
  it('links two requests once, with a line in both histories, without moving their last activity', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const at = minutesAgo(60);
    const one = await storeRequest(company.id, { lastActivityAt: at });
    const other = await storeRequest(null, { lastActivityAt: at });

    expect(
      await linkRequests(ctx, support, {
        request: String(one.number),
        other: `ad-${String(other.number)}`,
      }),
    ).toEqual({ changed: true, number: other.number });
    // Linked already, from either side.
    expect(
      await linkRequests(ctx, support, { request: other.id, other: String(one.number) }),
    ).toEqual({ changed: false, number: one.number });

    const rows = await linkRowsOf(one.id);
    expect(rows).toHaveLength(1);
    expect([rows[0]?.requestId, rows[0]?.otherRequestId]).toEqual(linkPair(one.id, other.id));
    expect(await linkEntriesOf(one.id)).toEqual([[other.number, 'linked', 'staff']]);
    expect(await linkEntriesOf(other.id)).toEqual([[one.number, 'linked', 'staff']]);
    expect((await storedRequest(one.id))?.lastActivityAt).toEqual(at);
    expect((await storedRequest(other.id))?.lastActivityAt).toEqual(at);
    expect(await linkedRequests(db, one.id)).toEqual([
      {
        number: other.number,
        title: other.title,
        status: other.status,
        company: null,
        companyId: null,
      },
    ]);
    expect(await linkedRequests(db, other.id)).toEqual([
      {
        number: one.number,
        title: one.title,
        status: one.status,
        company: company.name,
        companyId: company.id,
      },
    ]);
  });

  it('unlinks two requests with a line in both histories, and changes nothing when they aren’t linked', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const one = await storeRequest(company.id);
    const other = await storeRequest(company.id);
    await linkRequests(ctx, support, { request: one.id, other: String(other.number) });

    expect(
      await unlinkRequests(ctx, support, { request: other.id, other: String(one.number) }),
    ).toEqual({ changed: true, number: one.number });
    expect(
      await unlinkRequests(ctx, support, { request: one.id, other: String(other.number) }),
    ).toEqual({ changed: false, number: other.number });

    expect(await linkRowsOf(one.id)).toEqual([]);
    expect(await linkEntriesOf(one.id)).toEqual([
      [other.number, 'linked', 'staff'],
      [other.number, 'unlinked', 'staff'],
    ]);
    expect(await linkEntriesOf(other.id)).toHaveLength(2);
  });

  it('queues news of each link made or removed for a webhook that chose links, on both requests', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const one = await storeRequest(company.id);
    const other = await storeRequest(company.id);
    const webhookId = await storeWebhook(db, { name: 'Links', events: ['links'] });
    await storeWebhook(db, { name: 'Tags', events: ['tags'] });
    await db.delete(queuedJob);

    await linkRequests(ctx, support, { request: one.id, other: String(other.number) });
    await unlinkRequests(ctx, support, { request: one.id, other: String(other.number) });

    const entries = await db
      .select({ id: requestEntry.id, requestId: requestEntry.requestId })
      .from(requestEntry)
      .where(or(eq(requestEntry.requestId, one.id), eq(requestEntry.requestId, other.id)));
    const jobs = await db
      .select({ payload: queuedJob.payload })
      .from(queuedJob)
      .where(eq(queuedJob.kind, 'request-update'));
    expect(entries).toHaveLength(4);
    expect(jobs.map(({ payload }) => payload)).toEqual(
      expect.arrayContaining(
        entries.map(({ id, requestId }) =>
          expect.objectContaining({ webhookId, event: 'links', entryId: id, requestId }),
        ),
      ),
    );
    expect(jobs).toHaveLength(4);
  });

  it('refuses the request itself, and a number that names no request the actor works on', async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const one = await storeRequest(company.id);

    await expect(
      linkRequests(ctx, support, { request: one.id, other: String(one.number) }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.links.self' });
    for (const other of ['999999', 'XY-1', 'not a number']) {
      // eslint-disable-next-line no-await-in-loop -- one refusal after another, in order
      await expect(linkRequests(ctx, support, { request: one.id, other })).rejects.toMatchObject({
        code: 'invalid',
        key: 'errors.links.unknown',
      });
    }
    await expect(
      linkRequests(ctx, support, { request: one.id, other: '  ' }),
    ).rejects.toBeInstanceOf(ZodError);
    await expect(
      linkRequests(ctx, support, { request: one.id, other: '1'.repeat(31) }),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('refuses someone at the company, who can’t tell another of its requests from one they can’t see', async () => {
    const company = await createCompany(db);
    const elsewhere = await createCompany(db, { name: 'Adiutor Tests Elsewhere' });
    const actor = await memberActor(db, company.id, 'admin');
    const one = await storeRequest(company.id);
    const theirs = await storeRequest(company.id);
    const hidden = await storeRequest(elsewhere.id);

    for (const other of [String(theirs.number), String(hidden.number)]) {
      // eslint-disable-next-line no-await-in-loop -- one refusal after another, in order
      await expect(linkRequests(ctx, actor, { request: one.id, other })).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
    expect(await linkRowsOf(one.id)).toEqual([]);
  });

  it(`holds at most ${String(MAX_LINKS_PER_REQUEST)} links on either request`, async () => {
    const company = await createCompany(db);
    const support = await staffActor(db, 'support');
    const full = await storeRequest(company.id);
    const others = await Promise.all(
      Array.from({ length: MAX_LINKS_PER_REQUEST + 1 }, () => storeRequest(company.id)),
    );
    for (const other of others.slice(0, MAX_LINKS_PER_REQUEST)) {
      // eslint-disable-next-line no-await-in-loop -- one link after another
      await linkRequests(ctx, support, { request: full.id, other: String(other.number) });
    }
    const last = others.at(-1);
    if (!last) {
      throw new Error('no request to link');
    }

    await expect(
      linkRequests(ctx, support, { request: full.id, other: String(last.number) }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.links.tooMany' });
    // From the other side too.
    await expect(
      linkRequests(ctx, support, { request: last.id, other: String(full.number) }),
    ).rejects.toMatchObject({ code: 'invalid', key: 'errors.links.tooMany' });
  });

  it('refuses a link to a deactivated company’s request', async () => {
    const company = await createCompany(db);
    const deactivated = await createCompany(db, { name: 'Adiutor Tests Deactivated' });
    const support = await staffActor(db, 'support');
    const one = await storeRequest(company.id);
    const other = await storeRequest(deactivated.id);
    await db
      .update(companyTable)
      .set({ deactivatedAt: new Date() })
      .where(eq(companyTable.id, deactivated.id));

    await expect(
      linkRequests(ctx, support, { request: one.id, other: String(other.number) }),
    ).rejects.toMatchObject({ code: 'invalid' });
    expect(await linkRowsOf(one.id)).toEqual([]);
  });

  it('shows links only to the staff, and an entry about a request that’s gone without it', async () => {
    const company = await createCompany(db);
    const gone = await createCompany(db, { name: 'Adiutor Tests Gone' });
    const support = await staffActor(db, 'support');
    const client = await memberActor(db, company.id, 'client');
    const one = await storeRequest(company.id);
    const other = await storeRequest(company.id);
    const leaving = await storeRequest(gone.id);
    await linkRequests(ctx, support, { request: one.id, other: String(other.number) });
    await linkRequests(ctx, support, { request: one.id, other: String(leaving.number) });
    await db.delete(companyTable).where(eq(companyTable.id, gone.id));

    const staffView = await getRequest(ctx, support, one.id);
    expect(staffView.links?.map(({ number }) => number)).toEqual([other.number]);
    expect(
      staffView.entries.filter(({ kind }) => kind === 'link').map(({ related }) => related),
    ).toEqual(
      expect.arrayContaining([
        null,
        { number: other.number, title: other.title, companyId: other.companyId },
      ]),
    );

    const companyView = await getRequest(ctx, client, one.id);
    expect(companyView.links).toBeNull();
    expect(companyView.entries.some(({ kind }) => kind === 'link')).toBe(false);
  });
});
