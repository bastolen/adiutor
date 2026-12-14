/**
 * @file Integration tests for reading requests through the API (decision
 * 0081): the list, one request and its history show the token's owner what
 * their pages show them; what only the staff see (priorities, tags, internal
 * notes) reaches only the staff, and a request they may not read is not found.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requestEntry } from '@/db/schema';
import { entryListSchema, requestListSchema, requestSchema } from '@/server/api';

import {
  createCompany,
  memberActor,
  saveSettings,
  staffActor,
  storeRequest,
  storeRequestTags,
  storeTag,
} from '../../../../../tests/integration/helpers';
import { call, db, routeContext, tokenFor } from '../_lib/test-helpers';
import { GET as getEntries } from './[ref]/entries/route';
import { GET as getOne } from './[ref]/route';
import { GET as getList } from './route';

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
 * A company with a request that has a tag, a reply, an internal note and a
 * change of status, someone at the company, a support staff member, and a
 * request of another company.
 *
 * @returns What the tests use.
 */
async function world() {
  const company = await createCompany(db, { name: 'Adiutor Tests' });
  const other = await createCompany(db, { name: 'Adiutor Tests Other' });
  const client = await memberActor(db, company.id, 'client');
  const support = await staffActor(db, 'support');
  const stored = await storeRequest(db, company.id, { createdBy: client.id, priority: 'high' });
  const elsewhere = await storeRequest(db, other.id);
  const found = await storeTag(db);
  await storeRequestTags(db, stored.id, [found.id]);
  await db.insert(requestEntry).values([
    {
      requestId: stored.id,
      kind: 'comment',
      authorSide: 'company',
      authorId: client.id,
      body: 'It still prints blank pages.',
    },
    {
      requestId: stored.id,
      kind: 'note',
      authorSide: 'staff',
      authorId: support.id,
      body: 'Only for the staff.',
    },
    {
      requestId: stored.id,
      kind: 'status',
      authorSide: 'staff',
      authorId: support.id,
      fromValue: 'open',
      toValue: 'todo',
    },
  ]);
  return {
    stored,
    elsewhere,
    clientToken: await tokenFor(client.id),
    staffToken: await tokenFor(support.id),
  };
}

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

describe('GET /api/v1/requests', () => {
  it('lists what the owner may read, the staff’s details only for the staff', async () => {
    const { stored, elsewhere, clientToken, staffToken } = await world();

    const forClient = requestListSchema.parse(
      await (
        await getList(call('/api/v1/requests?status=all', clientToken), routeContext({}))
      ).json(),
    );
    const forStaff = requestListSchema.parse(
      await (
        await getList(call('/api/v1/requests?status=all&pageSize=50', staffToken), routeContext({}))
      ).json(),
    );

    expect(forClient.data.map(({ id }) => id)).toEqual([stored.id]);
    expect(forClient.data[0]).not.toHaveProperty('priority');
    expect(forClient.data[0]).not.toHaveProperty('tags');
    expect(forClient).toMatchObject({
      page: 1,
      pageSize: 25,
      total: 1,
      links: { next: null, prev: null },
    });
    const seen = forStaff.data.find(({ id }) => id === stored.id);
    expect(seen).toMatchObject({ priority: 'high', tags: [{ key: 'billing', name: 'Billing' }] });
    expect(forStaff.data.map(({ id }) => id)).toContain(elsewhere.id);
    expect(forStaff.pageSize).toBe(50);
  });

  it('refuses a page size the lists don’t offer', async () => {
    const { clientToken } = await world();

    const response = await getList(
      call('/api/v1/requests?pageSize=1000', clientToken),
      routeContext({}),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'invalid' });
  });
});

describe('the links of a page', () => {
  it('point at Adiutor’s own address, with the known parameters only', async () => {
    const { stored, staffToken } = await world();
    await db.insert(requestEntry).values(
      Array.from({ length: 30 }, (_, index) => ({
        requestId: stored.id,
        kind: 'comment' as const,
        authorSide: 'staff' as const,
        body: `Reply ${index + 1}.`,
      })),
    );
    const ref = String(stored.number);
    // As if the call came in on another host, with a parameter the API doesn't know.
    const request = new Request(
      `https://elsewhere.test/api/v1/requests/${ref}/entries?page=2&pageSize=25&next=https://elsewhere.test`,
      { headers: { Authorization: `Bearer ${staffToken}` } },
    );

    const page = entryListSchema.parse(
      await (await getEntries(request, routeContext({ ref }))).json(),
    );

    expect(page).toMatchObject({ page: 2, pageSize: 25 });
    expect(page.data.length).toBe(page.total - 25);
    expect(page.links).toEqual({
      self: `https://adiutor.test/api/v1/requests/${ref}/entries?page=2&pageSize=25`,
      next: null,
      prev: `https://adiutor.test/api/v1/requests/${ref}/entries?page=1&pageSize=25`,
    });
  });
});

describe('GET /api/v1/requests/{ref}', () => {
  it('finds a request by its number with the prefix, in any case, or by its ID', async () => {
    const { stored, clientToken } = await world();
    const refs = [`AD-${stored.number}`, `ad-${stored.number}`, stored.id];

    const answers = await Promise.all(
      refs.map((ref) =>
        getOne(call(`/api/v1/requests/${ref}`, clientToken), routeContext({ ref })),
      ),
    );

    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    const other = `XY-${stored.number}`;
    expect(
      (await getOne(call(`/api/v1/requests/${other}`, clientToken), routeContext({ ref: other })))
        .status,
    ).toBe(404);
  });

  it('reads a request by number, and hides another company’s', async () => {
    const { stored, elsewhere, clientToken, staffToken } = await world();

    const forClient = requestSchema.parse(
      await (
        await getOne(
          call(`/api/v1/requests/${stored.number}`, clientToken),
          routeContext({ ref: String(stored.number) }),
        )
      ).json(),
    );
    const forStaff = requestSchema.parse(
      await (
        await getOne(
          call(`/api/v1/requests/${stored.id}`, staffToken),
          routeContext({ ref: stored.id }),
        )
      ).json(),
    );
    const hidden = await getOne(
      call(`/api/v1/requests/${elsewhere.id}`, clientToken),
      routeContext({ ref: elsewhere.id }),
    );

    expect(forClient.data).toMatchObject({
      id: stored.id,
      url: `https://adiutor.test/requests/AD-${stored.number}`,
      description: 'It prints blank pages.',
    });
    expect(forClient.data.raisedBy).not.toHaveProperty('userId');
    expect(forClient.data).not.toHaveProperty('priority');
    expect(forClient.data).not.toHaveProperty('links');
    expect(forStaff.data).toMatchObject({
      priority: 'high',
      tags: [{ key: 'billing' }],
      links: [],
    });
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toMatchObject({ code: 'not_found' });
  });
});

describe('GET /api/v1/requests/{ref}/entries', () => {
  it('pages the history oldest first, internal notes only for the staff', async () => {
    const { stored, clientToken, staffToken } = await world();
    const ref = String(stored.number);

    const forClient = entryListSchema.parse(
      await (
        await getEntries(
          call(`/api/v1/requests/${ref}/entries`, clientToken),
          routeContext({ ref }),
        )
      ).json(),
    );
    const forStaff = entryListSchema.parse(
      await (
        await getEntries(call(`/api/v1/requests/${ref}/entries`, staffToken), routeContext({ ref }))
      ).json(),
    );
    const later = entryListSchema.parse(
      await (
        await getEntries(
          call(`/api/v1/requests/${ref}/entries?page=2&pageSize=25`, staffToken),
          routeContext({ ref }),
        )
      ).json(),
    );

    expect(forClient.data.map(({ kind }) => kind)).toEqual(['comment', 'status']);
    expect(forClient.data[0]).toMatchObject({ text: 'It still prints blank pages.' });
    expect(forClient.total).toBe(2);
    expect(forStaff.data.map(({ kind }) => kind)).toEqual(['comment', 'note', 'status']);
    expect(later).toMatchObject({ data: [], total: 3, links: { next: null } });
    expect(later.links.prev).toContain('page=1');
  });
});
