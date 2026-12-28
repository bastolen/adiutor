/**
 * @file Integration tests for what a company's own app reaches through the
 * API (decision 0106): on every route, its person's requests and time at
 * that company, as someone there. Never another company they're at, an
 * internal request, or what their staff role would add.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { oauthApp, oauthGrant, request, requestEntry, user } from '@/db/schema';
import { firstRow } from '@/lib/defined';

import {
  addMember,
  createCompany,
  saveSettings,
  staffActor,
  storeRequest,
} from '../../../../../tests/integration/helpers';
import { GET as getHours } from '../companies/[company]/hours/route';
import { GET as getCompanies } from '../companies/route';
import { GET as getMe } from '../me/route';
import { GET as getEntries } from '../requests/[ref]/entries/route';
import { POST as note } from '../requests/[ref]/notes/route';
import { POST as reply } from '../requests/[ref]/replies/route';
import { GET as getOne } from '../requests/[ref]/route';
import { POST as answer } from '../requests/[ref]/solution/route';
import { POST as setStatus } from '../requests/[ref]/status/route';
import { DELETE as removeTime, PATCH as correctTime } from '../requests/[ref]/time/[id]/route';
import { GET as getTime, POST as logTime } from '../requests/[ref]/time/route';
import { GET as getRequests, POST as raise } from '../requests/route';
import { call, db, routeContext, send, tokenFor } from './test-helpers';

vi.mock('server-only', () => ({}));
// The test database in place of the app's.
vi.mock('@/server/app-context', async () => ({ default: (await import('./test-helpers')).ctx }));
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  /** Outside Next.js, there's no request to wait for. */
  connection: vi.fn(async () => {}),
}));

/** No route parameters. */
const NONE = routeContext({});

/** Time to log or correct, as the API takes it. */
const TIME = { minutes: 30, day: '2026-12-01', description: 'Replaced the toner.' };

/** An ID nothing has, for the routes that name a time entry. */
const NO_TIME = '0199a000-0000-7000-8000-000000000009';

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true, 'hours.enabled': true });
});

/**
 * A Support staff member who's also a Client at two companies, with a token
 * of an app of the first, and a request at each company and an internal one.
 *
 * @returns What the tests use.
 */
async function world() {
  const own = await createCompany(db, { name: 'Adiutor Tests' });
  const other = await createCompany(db);
  const person = await staffActor(db, 'support');
  await addMember(db, own.id, person.id, 'client');
  await addMember(db, other.id, person.id, 'client');
  const app = firstRow(
    await db
      .insert(oauthApp)
      .values({
        name: 'Adiutor Tests Sync',
        kind: 'public',
        audience: 'company',
        companyId: own.id,
        scopes: ['read', 'write'],
        redirectUris: ['https://adiutor.test/oauth/callback'],
      })
      .returning({ id: oauthApp.id }),
    'the app',
  );
  const grant = firstRow(
    await db
      .insert(oauthGrant)
      .values({ appId: app.id, userId: person.id, scopes: ['read', 'write'] })
      .returning({ id: oauthGrant.id }),
    'the connection',
  );
  return {
    own,
    other,
    token: await tokenFor(person.id, { grantId: grant.id, scopes: ['read', 'write'] }),
    personal: await tokenFor(person.id, { scopes: ['read', 'write'] }),
    ownRequest: await storeRequest(db, own.id),
    otherRequest: await storeRequest(db, other.id),
    internal: await storeRequest(db, null),
  };
}

/**
 * Calls every route that names a request, with bodies the routes take.
 *
 * @param token - The token.
 * @param ref - The request's number.
 * @returns Each route's status, by name.
 */
async function everyRequestRoute(token: string, ref: string): Promise<Record<string, number>> {
  const path = `/api/v1/requests/${ref}`;
  const one = routeContext({ ref });
  const entry = routeContext({ ref, id: NO_TIME });
  const answers = {
    read: await getOne(call(path, token), one),
    entries: await getEntries(call(`${path}/entries`, token), one),
    time: await getTime(call(`${path}/time`, token), one),
    reply: await reply(send(`${path}/replies`, token, { body: 'Hello' }), one),
    note: await note(send(`${path}/notes`, token, { body: 'Hello' }), one),
    status: await setStatus(send(`${path}/status`, token, { status: 'in_progress' }), one),
    solution: await answer(send(`${path}/solution`, token, { answer: 'approve' }), one),
    logTime: await logTime(send(`${path}/time`, token, TIME), one),
    correctTime: await correctTime(
      send(`${path}/time/${NO_TIME}`, token, { ...TIME, version: 1 }, { method: 'PATCH' }),
      entry,
    ),
    removeTime: await removeTime(
      send(`${path}/time/${NO_TIME}?version=1`, token, { version: 1 }, { method: 'DELETE' }),
      entry,
    ),
  };
  return Object.fromEntries(Object.entries(answers).map(([name, { status }]) => [name, status]));
}

describe('a company’s app', () => {
  it('finds nothing of another company or the staff, on any route', async () => {
    const { other, token, personal, otherRequest, internal } = await world();

    for (const { number } of [otherRequest, internal]) {
      // eslint-disable-next-line no-await-in-loop -- One request after another.
      const statuses = await everyRequestRoute(token, String(number));
      expect(new Set(Object.values(statuses)), JSON.stringify(statuses)).toEqual(new Set([404]));
    }
    expect(await db.$count(requestEntry)).toBe(0);
    const hours = routeContext({ company: other.id });
    const path = `/api/v1/companies/${other.id}/hours`;
    expect((await getHours(call(path, token), hours)).status).toBe(404);
    // The same person's own token does reach them: it's the app that doesn't.
    expect(
      (
        await getOne(
          call(`/api/v1/requests/${internal.number}`, personal),
          routeContext({ ref: String(internal.number) }),
        )
      ).status,
    ).toBe(200);
  });

  it('lists only its company, its requests and the person’s role there', async () => {
    const { own, token, ownRequest } = await world();

    const companies = (await (
      await getCompanies(call('/api/v1/companies', token), NONE)
    ).json()) as {
      data: { id: string }[];
    };
    expect(companies.data.map(({ id }) => id)).toEqual([own.id]);
    const requests = (await (await getRequests(call('/api/v1/requests', token), NONE)).json()) as {
      data: { id: string }[];
      total: number;
    };
    expect(requests.data.map(({ id }) => id)).toEqual([ownRequest.id]);
    expect(requests.total).toBe(1);
    const me = (await (await getMe(call('/api/v1/me', token), NONE)).json()) as {
      data: { user: unknown };
    };
    expect(me.data.user).toMatchObject({
      staffRole: null,
      companies: [{ id: own.id, role: 'client' }],
    });
  });

  it('works on its company’s requests as someone there, without the staff’s part', async () => {
    const { token, ownRequest } = await world();

    const statuses = await everyRequestRoute(token, String(ownRequest.number));

    expect(statuses).toMatchObject({ read: 200, entries: 200, time: 200, reply: 201 });
    expect(statuses.note).toBe(403);
    expect(statuses.logTime).toBe(403);
    const [entry] = await db
      .select({ side: requestEntry.authorSide })
      .from(requestEntry)
      .where(eq(requestEntry.kind, 'comment'));
    expect(entry?.side).toBe('company');
    const ref = String(ownRequest.number);
    const read = await getOne(call(`/api/v1/requests/${ref}`, token), routeContext({ ref }));
    expect(await read.json()).not.toHaveProperty('data.priority');
  });

  it('answers a solution only for someone who doesn’t work on requests as staff', async () => {
    const { own, token, personal } = await world();
    const waiting = await storeRequest(db, own.id, { status: 'proposed' });
    const ref = String(waiting.number);
    /**
     * Approves the solution.
     *
     * @param as - The token.
     * @returns The answer's status.
     */
    const approve = async (as: string): Promise<number> => {
      const path = `/api/v1/requests/${ref}/solution`;
      return (await answer(send(path, as, { answer: 'approve' }), routeContext({ ref }))).status;
    };

    // Their own token is refused for their staff role, so the app's is too.
    expect(await approve(personal)).toBe(403);
    expect(await approve(token)).toBe(403);
    // Once they're off the staff, they answer as the Client they are.
    await db.update(user).set({ platformRole: null });
    expect(await approve(token)).toBe(200);
  });

  it('raises requests only at its company, on the company’s side', async () => {
    const { own, other, token } = await world();
    const fields = { title: 'The printer is broken', description: 'Blank pages.', type: 'bug' };
    /**
     * Raises a request.
     *
     * @param company - Where; `null` for an internal request.
     * @returns The answer's status.
     */
    const raiseAt = async (company: string | null) =>
      (await raise(send('/api/v1/requests', token, { ...fields, company }), NONE)).status;

    expect(await raiseAt(other.id)).toBe(404);
    expect(await raiseAt(null)).toBe(404);
    expect(await raiseAt(own.id)).toBe(201);
    const [raised] = await db
      .select({ companyId: request.companyId, side: request.createdBySide })
      .from(request)
      .where(eq(request.title, fields.title));
    expect(raised).toEqual({ companyId: own.id, side: 'company' });
  });
});
