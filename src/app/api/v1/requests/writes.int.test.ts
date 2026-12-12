/**
 * @file Integration tests for changing requests through the API (decision
 * 0082): a token with the `write` scope raises and replies as its owner,
 * through the same services as the pages, marked "via the API"; a token
 * that only reads is refused, and the services' own rules decide the rest.
 */
import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiIdempotency, request, requestEntry, requestTime } from '@/db/schema';
import {
  loggedTimeSchema,
  replyAnswerSchema,
  requestSchema,
  statusAnswerSchema,
} from '@/server/api';

import {
  createCompany,
  memberActor,
  queuedJobKinds,
  saveSettings,
  staffActor,
  storeField,
  storeRequest,
  storeWebhook,
} from '../../../../../tests/integration/helpers';
import { db, routeContext, send, tokenFor } from '../_lib/test-helpers';
import { POST as note } from './[ref]/notes/route';
import { POST as reply } from './[ref]/replies/route';
import { POST as answer } from './[ref]/solution/route';
import { POST as setStatus } from './[ref]/status/route';
import { DELETE as removeLogged, PATCH as correct } from './[ref]/time/[id]/route';
import { POST as log } from './[ref]/time/route';
import { POST as raise } from './route';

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

/** A route without parameters. */
const NONE = routeContext({});

/** What raising a request takes, for a company to fill in. */
const RAISE = {
  title: 'The printer is broken',
  description: 'It prints **blank** pages.',
  type: 'bug',
};

/**
 * What a token that may change things holds.
 *
 * @returns Its scopes.
 */
function write(): { scopes: ('read' | 'write')[] } {
  return { scopes: ['read', 'write'] };
}

/**
 * A company with someone at it who may raise requests, a support staff
 * member, and a token for each that may change things.
 *
 * @returns What the tests use.
 */
async function world() {
  const company = await createCompany(db, { name: 'Adiutor Tests' });
  const client = await memberActor(db, company.id, 'client');
  const support = await staffActor(db, 'support');
  return {
    company,
    client,
    support,
    clientToken: await tokenFor(client.id, write()),
    supportToken: await tokenFor(support.id, write()),
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  await saveSettings(db, { 'api.enabled': true });
});

describe('POST /api/v1/requests', () => {
  it('raises a request as the owner, marked via the API, and answers where it is', async () => {
    const { company, client, clientToken } = await world();
    await storeWebhook(db, { events: ['raised'] });

    const response = await raise(
      send('/api/v1/requests', clientToken, { ...RAISE, company: company.id }),
      NONE,
    );

    expect(response.status).toBe(201);
    const { data } = requestSchema.parse(await response.json());
    expect(response.headers.get('Location')).toBe(`/api/v1/requests/${data.number}`);
    expect(data).toMatchObject({
      title: 'The printer is broken',
      status: 'open',
      company: { id: company.id },
    });
    const [stored] = await db
      .select({ via: request.via, createdBy: request.createdBy })
      .from(request)
      .where(eq(request.id, data.id));
    expect(stored).toEqual({ via: 'api', createdBy: client.id });
    expect(await queuedJobKinds(db)).toContain('request-update');
  });

  it('raises a request by the company’s URL name, and an internal one for the staff', async () => {
    const { company, clientToken, supportToken } = await world();

    const byName = await raise(
      send('/api/v1/requests', clientToken, { ...RAISE, company: company.slug }),
      NONE,
    );
    expect(byName.status).toBe(201);
    const internal = await raise(
      send('/api/v1/requests', supportToken, { ...RAISE, company: null }),
      NONE,
    );
    expect(internal.status).toBe(201);
    expect(requestSchema.parse(await internal.json()).data.company).toBeNull();
    const refused = await raise(
      send('/api/v1/requests', clientToken, { ...RAISE, company: null }),
      NONE,
    );
    expect(refused.status).toBeGreaterThanOrEqual(400);
  });

  it('asks for the required fields, as the page does', async () => {
    const { company, clientToken } = await world();
    await storeField(db, { required: true });

    const refused = await raise(
      send('/api/v1/requests', clientToken, { ...RAISE, company: company.id }),
      NONE,
    );
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      code: 'invalid',
      detail: expect.stringContaining('Order number'),
    });
    const filled = await raise(
      send('/api/v1/requests', clientToken, {
        ...RAISE,
        company: company.id,
        fields: { order_number: 'AD-1001' },
      }),
      NONE,
    );
    expect(filled.status).toBe(201);
  });

  it('refuses a token that only reads, and another company', async () => {
    const { company, client } = await world();
    const other = await createCompany(db, { name: 'Adiutor Tests Other' });
    const readOnly = await tokenFor(client.id);
    const clientToken = await tokenFor(client.id, write());

    const forbidden = await raise(
      send('/api/v1/requests', readOnly, { ...RAISE, company: company.id }),
      NONE,
    );
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: 'insufficient_scope' });
    const elsewhere = await raise(
      send('/api/v1/requests', clientToken, { ...RAISE, company: other.id }),
      NONE,
    );
    expect([403, 404]).toContain(elsewhere.status);
    expect(await db.$count(request)).toBe(0);
  });

  it('refuses a body that isn’t JSON, or is missing what it needs', async () => {
    const { company, clientToken } = await world();

    const plain = await raise(
      send('/api/v1/requests', clientToken, 'title=Broken', {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }),
      NONE,
    );
    expect(plain.status).toBe(415);
    const missing = await raise(
      send('/api/v1/requests', clientToken, { company: company.id, title: 'Broken' }),
      NONE,
    );
    expect(missing.status).toBe(400);
    expect(await missing.json()).toMatchObject({ detail: expect.stringMatching(/^description: /) });
    const broken = await raise(send('/api/v1/requests', clientToken, '{"title":'), NONE);
    expect(broken.status).toBe(400);
    expect(await db.$count(request)).toBe(0);
  });
});

describe('POST /api/v1/requests/{ref}/replies', () => {
  it('replies as the owner by the number with the prefix, marked via the API', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    await storeWebhook(db, { events: ['reply'] });

    const response = await reply(
      send(`/api/v1/requests/AD-${stored.number}/replies`, clientToken, {
        body: 'It still prints blank pages.',
      }),
      routeContext({ ref: `AD-${stored.number}` }),
    );

    expect(response.status).toBe(201);
    expect(replyAnswerSchema.parse(await response.json())).toEqual({ data: { status: 'open' } });
    const entries = await db
      .select({ authorId: requestEntry.authorId, body: requestEntry.body, via: requestEntry.via })
      .from(requestEntry)
      .where(and(eq(requestEntry.requestId, stored.id), eq(requestEntry.kind, 'comment')));
    expect(entries).toEqual([
      { authorId: client.id, body: 'It still prints blank pages.', via: 'api' },
    ]);
    expect(await queuedJobKinds(db)).toContain('request-update');
  });

  it('sends the staff’s reply as the solution, which a company can’t', async () => {
    const { company, client, clientToken, supportToken } = await world();
    const stored = await storeRequest(db, company.id, {
      createdBy: client.id,
      status: 'in_progress',
    });
    const ref = String(stored.number);

    const solution = await reply(
      send(`/api/v1/requests/${ref}/replies`, supportToken, {
        body: 'Fixed in the latest release.',
        solution: true,
      }),
      routeContext({ ref }),
    );
    expect(solution.status).toBe(201);
    expect(await solution.json()).toEqual({ data: { status: 'proposed' } });
    const statuses = await db
      .select({ to: requestEntry.toValue, via: requestEntry.via })
      .from(requestEntry)
      .where(and(eq(requestEntry.requestId, stored.id), eq(requestEntry.kind, 'status')));
    expect(statuses).toEqual([{ to: 'proposed', via: 'api' }]);

    const refused = await reply(
      send(`/api/v1/requests/${ref}/replies`, clientToken, { body: 'Solved?', solution: true }),
      routeContext({ ref }),
    );
    expect(refused.status).toBe(403);
  });

  it('refuses a status with the solution, a token that only reads, and another company’s', async () => {
    const { company, client, supportToken } = await world();
    const other = await createCompany(db, { name: 'Adiutor Tests Other' });
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const elsewhere = await storeRequest(db, other.id);
    const readOnly = await tokenFor(client.id);
    const clientToken = await tokenFor(client.id, write());

    const both = await reply(
      send(`/api/v1/requests/${stored.number}/replies`, supportToken, {
        body: 'Fixed.',
        solution: true,
        status: 'done',
      }),
      routeContext({ ref: String(stored.number) }),
    );
    expect(both.status).toBe(400);
    const scoped = await reply(
      send(`/api/v1/requests/${stored.number}/replies`, readOnly, { body: 'Hello' }),
      routeContext({ ref: String(stored.number) }),
    );
    expect(scoped.status).toBe(403);
    const hidden = await reply(
      send(`/api/v1/requests/${elsewhere.number}/replies`, clientToken, { body: 'Hello' }),
      routeContext({ ref: String(elsewhere.number) }),
    );
    expect(hidden.status).toBe(404);
    expect(await db.$count(requestEntry, eq(requestEntry.kind, 'comment'))).toBe(0);
  });
});

/**
 * The kinds, authors' sides and marks of a request's entries, oldest first.
 *
 * @param requestId - The request.
 * @returns Each entry's kind, `to` value and `via`.
 */
async function entriesOf(requestId: string) {
  return db
    .select({ kind: requestEntry.kind, to: requestEntry.toValue, via: requestEntry.via })
    .from(requestEntry)
    .where(eq(requestEntry.requestId, requestId))
    .orderBy(requestEntry.id);
}

describe('POST /api/v1/requests/{ref}/status', () => {
  it('changes the status as the owner, marked via the API, and leaves a same status alone', async () => {
    const { company, client, supportToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = `AD-${stored.number}`;

    const changed = await setStatus(
      send(`/api/v1/requests/${ref}/status`, supportToken, { status: 'in_progress' }),
      routeContext({ ref }),
    );
    expect(changed.status).toBe(200);
    expect(statusAnswerSchema.parse(await changed.json())).toEqual({
      data: { changed: true, status: 'in_progress' },
    });
    const same = await setStatus(
      send(`/api/v1/requests/${ref}/status`, supportToken, { status: 'in_progress' }),
      routeContext({ ref }),
    );
    expect(await same.json()).toEqual({ data: { changed: false, status: 'in_progress' } });
    expect(await entriesOf(stored.id)).toEqual([{ kind: 'status', to: 'in_progress', via: 'api' }]);
  });

  it('refuses a stale status with 409, waiting for approval, and a status not the owner’s', async () => {
    const { company, client, clientToken, supportToken } = await world();
    const stored = await storeRequest(db, company.id, {
      createdBy: client.id,
      status: 'in_progress',
    });
    const ref = String(stored.number);

    const stale = await setStatus(
      send(`/api/v1/requests/${ref}/status`, supportToken, { status: 'done', from: 'open' }),
      routeContext({ ref }),
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ code: 'conflict' });
    const proposed = await setStatus(
      send(`/api/v1/requests/${ref}/status`, supportToken, { status: 'proposed' }),
      routeContext({ ref }),
    );
    expect(proposed.status).toBe(400);
    const notTheirs = await setStatus(
      send(`/api/v1/requests/${ref}/status`, clientToken, { status: 'todo' }),
      routeContext({ ref }),
    );
    expect(notTheirs.status).toBe(403);
    expect(await entriesOf(stored.id)).toEqual([]);
  });
});

describe('POST /api/v1/requests/{ref}/solution', () => {
  it('lets the company deny a solution with its reason, both marked via the API', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, {
      createdBy: client.id,
      status: 'proposed',
    });
    const ref = String(stored.number);

    const denied = await answer(
      send(`/api/v1/requests/${ref}/solution`, clientToken, {
        answer: 'deny',
        reason: 'It still prints blank pages.',
      }),
      routeContext({ ref }),
    );

    expect(denied.status).toBe(200);
    expect(await denied.json()).toEqual({ data: { status: 'in_progress' } });
    expect(await entriesOf(stored.id)).toEqual([
      { kind: 'comment', to: null, via: 'api' },
      { kind: 'status', to: 'in_progress', via: 'api' },
    ]);
    const again = await answer(
      send(`/api/v1/requests/${ref}/solution`, clientToken, { answer: 'approve' }),
      routeContext({ ref }),
    );
    expect(again.status).toBe(409);
  });

  it('refuses the staff and an answer that isn’t one', async () => {
    const { company, client, clientToken, supportToken } = await world();
    const stored = await storeRequest(db, company.id, {
      createdBy: client.id,
      status: 'proposed',
    });
    const ref = String(stored.number);

    const staff = await answer(
      send(`/api/v1/requests/${ref}/solution`, supportToken, { answer: 'approve' }),
      routeContext({ ref }),
    );
    expect(staff.status).toBe(403);
    const unknown = await answer(
      send(`/api/v1/requests/${ref}/solution`, clientToken, { answer: 'maybe' }),
      routeContext({ ref }),
    );
    expect(unknown.status).toBe(400);
    expect(await entriesOf(stored.id)).toEqual([]);
  });
});

describe('POST /api/v1/requests/{ref}/notes', () => {
  it('adds a note for the staff, marked via the API, and refuses the company', async () => {
    const { company, client, clientToken, supportToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = `ad-${stored.number}`;

    const added = await note(
      send(`/api/v1/requests/${ref}/notes`, supportToken, { body: 'Ask the vendor.' }),
      routeContext({ ref }),
    );
    expect(added.status).toBe(201);
    expect(await added.text()).toBe('');
    const refused = await note(
      send(`/api/v1/requests/${ref}/notes`, clientToken, { body: 'Can I see this?' }),
      routeContext({ ref }),
    );
    expect(refused.status).toBe(403);
    expect(await entriesOf(stored.id)).toEqual([{ kind: 'note', to: null, via: 'api' }]);
  });
});

/** A day that has passed wherever Adiutor's default zone is, as `YYYY-MM-DD`. */
const WORKED_ON = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);

describe('the time on a request', () => {
  beforeEach(async () => {
    await saveSettings(db, { 'hours.enabled': true });
  });

  it('logs, corrects and removes time as the owner, each marked via the API', async () => {
    const { company, client, supportToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = `AD-${stored.number}`;

    const logged = await log(
      send(`/api/v1/requests/${ref}/time`, supportToken, {
        day: WORKED_ON,
        minutes: 90,
        description: 'Replaced the toner.',
      }),
      routeContext({ ref }),
    );
    expect(logged.status).toBe(201);
    const { data } = loggedTimeSchema.parse(await logged.json());
    expect(data).toMatchObject({ day: WORKED_ON, minutes: 90, counts: true, version: 1 });

    const corrected = await correct(
      send(
        `/api/v1/requests/${ref}/time/${data.id}`,
        supportToken,
        { version: 1, minutes: 120 },
        { method: 'PATCH' },
      ),
      routeContext({ ref, id: data.id }),
    );
    expect(corrected.status).toBe(200);
    expect(loggedTimeSchema.parse(await corrected.json()).data).toMatchObject({
      minutes: 120,
      description: 'Replaced the toner.',
      version: 2,
    });

    const removed = await removeLogged(
      send(`/api/v1/requests/${ref}/time/${data.id}?version=2`, supportToken, '', {
        method: 'DELETE',
      }),
      routeContext({ ref, id: data.id }),
    );
    expect(removed.status).toBe(204);
    expect(await entriesOf(stored.id)).toEqual([
      { kind: 'time', to: 'logged', via: 'api' },
      { kind: 'time', to: 'changed', via: 'api' },
      { kind: 'time', to: 'removed', via: 'api' },
    ]);
  });

  it('refuses a stale version with 409, and a removal without one', async () => {
    const { company, client, supportToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);
    const logged = await log(
      send(`/api/v1/requests/${ref}/time`, supportToken, {
        day: WORKED_ON,
        minutes: 30,
        description: 'Called the vendor.',
      }),
      routeContext({ ref }),
    );
    const { data } = loggedTimeSchema.parse(await logged.json());

    const stale = await correct(
      send(
        `/api/v1/requests/${ref}/time/${data.id}`,
        supportToken,
        { version: 7, minutes: 45 },
        { method: 'PATCH' },
      ),
      routeContext({ ref, id: data.id }),
    );
    expect(stale.status).toBe(409);
    const unversioned = await removeLogged(
      send(`/api/v1/requests/${ref}/time/${data.id}`, supportToken, '', { method: 'DELETE' }),
      routeContext({ ref, id: data.id }),
    );
    expect(unversioned.status).toBe(400);
    expect(await entriesOf(stored.id)).toEqual([{ kind: 'time', to: 'logged', via: 'api' }]);
  });

  it('refuses the company, and everyone while logging time is off', async () => {
    const { company, client, clientToken, supportToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);
    const body = { day: WORKED_ON, minutes: 30, description: 'Called the vendor.' };

    const companySide = await log(
      send(`/api/v1/requests/${ref}/time`, clientToken, body),
      routeContext({ ref }),
    );
    expect(companySide.status).toBe(403);
    await saveSettings(db, { 'hours.enabled': false });
    const off = await log(
      send(`/api/v1/requests/${ref}/time`, supportToken, body),
      routeContext({ ref }),
    );
    expect(off.status).toBe(400);
    const tooLong = await log(
      send(`/api/v1/requests/${ref}/time`, supportToken, { ...body, minutes: 0 }),
      routeContext({ ref }),
    );
    expect(tooLong.status).toBe(400);
    expect(await entriesOf(stored.id)).toEqual([]);
  });
});

describe('time on a request with more entries than its page lists', () => {
  beforeEach(async () => {
    await saveSettings(db, { 'hours.enabled': true });
  });

  it('answers with time logged for an older day, and corrects it', async () => {
    const { company, client, support, supportToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);
    // More than the 500 the page lists, all on later days than the one logged below.
    await db.insert(requestTime).values(
      Array.from({ length: 501 }, () => ({
        requestId: stored.id,
        userId: support.id,
        workedOn: WORKED_ON,
        minutes: 15,
        rounding: 15,
        roundedMinutes: 15,
        counts: true,
        description: 'Checked the queue.',
      })),
    );
    const older = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);

    const logged = await log(
      send(`/api/v1/requests/${ref}/time`, supportToken, {
        day: older,
        minutes: 60,
        description: 'Set up the printer.',
      }),
      routeContext({ ref }),
    );
    expect(logged.status).toBe(201);
    const { data } = loggedTimeSchema.parse(await logged.json());
    expect(data).toMatchObject({ day: older, minutes: 60 });
    const corrected = await correct(
      send(
        `/api/v1/requests/${ref}/time/${data.id}`,
        supportToken,
        { version: 1, minutes: 90 },
        { method: 'PATCH' },
      ),
      routeContext({ ref, id: data.id }),
    );
    expect(corrected.status).toBe(200);
    expect(loggedTimeSchema.parse(await corrected.json()).data).toMatchObject({ minutes: 90 });
  });
});

describe('a change sent again with its Idempotency-Key', () => {
  /**
   * A reply to send, with a key.
   *
   * @param ref - The request's number.
   * @param token - The token.
   * @param key - The key.
   * @param body - What the reply says.
   * @returns The call.
   */
  const keyed = (ref: string, token: string, key: string, body = 'It still prints blank pages.') =>
    send(
      `/api/v1/requests/${ref}/replies`,
      token,
      { body },
      { headers: { 'Idempotency-Key': key } },
    );

  /**
   * The replies on a request.
   *
   * @param requestId - The request.
   * @returns How many there are.
   */
  const replies = (requestId: string) =>
    db.$count(
      requestEntry,
      and(eq(requestEntry.requestId, requestId), eq(requestEntry.kind, 'comment')),
    );

  it('counts once, and answers again as the first time', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);

    const first = await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));
    const again = await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));

    expect(first.status).toBe(201);
    expect(first.headers.get('Idempotent-Replayed')).toBeNull();
    expect(again.status).toBe(201);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await again.json()).toEqual(await first.json());
    expect(await replies(stored.id)).toBe(1);
  });

  it('raises once, with the same Location, and keeps a note’s empty answer', async () => {
    const { company, clientToken, supportToken } = await world();
    const body = { ...RAISE, company: company.id };
    const headers = { 'Idempotency-Key': 'raise-1' };

    const first = await raise(send('/api/v1/requests', clientToken, body, { headers }), NONE);
    const again = await raise(send('/api/v1/requests', clientToken, body, { headers }), NONE);
    expect(again.status).toBe(201);
    expect(again.headers.get('Location')).toBe(first.headers.get('Location'));
    expect(await db.$count(request)).toBe(1);

    const { data } = requestSchema.parse(await first.json());
    const ref = String(data.number);
    /**
     * Adds the same note with the same key.
     *
     * @returns The answer.
     */
    const noted = () =>
      note(
        send(
          `/api/v1/requests/${ref}/notes`,
          supportToken,
          { body: 'Ask the vendor.' },
          {
            headers: { 'Idempotency-Key': 'note-1' },
          },
        ),
        routeContext({ ref }),
      );
    expect((await noted()).status).toBe(201);
    const repeated = await noted();
    expect(repeated.status).toBe(201);
    expect(await repeated.text()).toBe('');
    expect(await db.$count(requestEntry, eq(requestEntry.kind, 'note'))).toBe(1);
  });

  it('refuses the key for another call, and a key that isn’t one', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);
    await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));

    const reused = await reply(
      keyed(ref, clientToken, 'reply-1', 'Something else.'),
      routeContext({ ref }),
    );
    expect(reused.status).toBe(422);
    expect(await reused.json()).toMatchObject({ code: 'idempotency_key_reused' });
    const bad = await reply(keyed(ref, clientToken, 'with space'), routeContext({ ref }));
    expect(bad.status).toBe(400);
    expect(await replies(stored.id)).toBe(1);
  });

  it('keeps nothing for a change that was refused, and counts a key per token', async () => {
    const { company, client, clientToken } = await world();
    const other = await tokenFor(client.id, write());
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);

    const refused = await reply(keyed(ref, clientToken, 'reply-1', '   '), routeContext({ ref }));
    expect(refused.status).toBe(400);
    expect(await db.$count(apiIdempotency)).toBe(0);
    expect((await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }))).status).toBe(
      201,
    );
    const elsewhere = await reply(keyed(ref, other, 'reply-1'), routeContext({ ref }));
    expect(elsewhere.headers.get('Idempotent-Replayed')).toBeNull();
    expect(await replies(stored.id)).toBe(2);
  });

  it('makes one change when the same call comes twice at once', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);

    const answers = await Promise.all([
      reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref })),
      reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref })),
    ]);

    expect(answers.map(({ status }) => status).sort()).toSatisfy((statuses: number[]) =>
      statuses.every((status) => status === 201 || status === 409),
    );
    expect(await replies(stored.id)).toBe(1);
  });

  it('says a call is still being made, then that its answer was lost', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);
    const sent = await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));
    expect(sent.status).toBe(201);
    // As if the answer hadn't been noted yet.
    await db.update(apiIdempotency).set({ status: 0, response: null });

    const pending = await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));
    expect(pending.status).toBe(409);
    expect((await pending.json()).detail).toContain('still being made');
    await db.update(apiIdempotency).set({ createdAt: sql`now() - interval '2 minutes'` });
    const lost = await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));
    expect(lost.status).toBe(409);
    expect((await lost.json()).detail).toContain('wasn’t kept');
    expect(await replies(stored.id)).toBe(1);
  });

  it('forgets a key after 24 hours, even before the retention job ran', async () => {
    const { company, client, clientToken } = await world();
    const stored = await storeRequest(db, company.id, { createdBy: client.id });
    const ref = String(stored.number);
    await reply(keyed(ref, clientToken, 'reply-1'), routeContext({ ref }));
    await db.update(apiIdempotency).set({ createdAt: sql`now() - interval '25 hours'` });

    const later = await reply(
      keyed(ref, clientToken, 'reply-1', 'Another day, another reply.'),
      routeContext({ ref }),
    );
    expect(later.status).toBe(201);
    expect(later.headers.get('Idempotent-Replayed')).toBeNull();
    expect(await replies(stored.id)).toBe(2);
    expect(await db.$count(apiIdempotency)).toBe(1);
  });
});
