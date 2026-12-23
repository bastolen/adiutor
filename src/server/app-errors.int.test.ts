/**
 * @file Integration tests for recording errors in the app: what is stored
 * (database values taken out of the message, the path without its query
 * string or tokens, the signed-in user), the reference a digest gives, the
 * log line (always one line, whatever a request sent), and the limit per IP
 * address.
 */
import { sql } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { appError } from '@/db/schema';
import { hasControlCharacter } from '@/lib/character-rules';
import { defined, firstRow } from '@/lib/defined';
import { referenceFromDigest } from '@/lib/error-reference';
import { ERROR_MESSAGE_MAX_LENGTH, ERROR_QUERY_MAX_LENGTH } from '@/lib/input-rules';

import { createUser, fromIp, inSequence, setupTestContext } from '../../tests/integration/helpers';
import { recordAppError, recordedPath } from './app-errors';
import { RATE_LIMITS } from './rate-limit';

const { db, ctx } = setupTestContext();

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Reads the stored errors.
 *
 * @returns Every column but the ID and time.
 */
async function stored() {
  return db
    .select({
      reference: appError.reference,
      digest: appError.digest,
      source: appError.source,
      routeType: appError.routeType,
      routePath: appError.routePath,
      path: appError.path,
      name: appError.name,
      message: appError.message,
      code: appError.code,
      query: appError.query,
      stack: appError.stack,
      userId: appError.userId,
    })
    .from(appError);
}

/**
 * Runs a query that fails in Postgres: an email address where an ID goes.
 *
 * @returns Drizzle's error for it, with Postgres's as its cause.
 */
async function failedQuery(): Promise<Error> {
  try {
    await db.execute(sql`select "id" from "user" where "id" = ${'jane@adiutor.test'}`);
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
    throw error;
  }
  throw new Error('The query was meant to fail');
}

describe('recordAppError', () => {
  it("stores a failed query under its digest's reference by why it failed, without values", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = Object.assign(await failedQuery(), { digest: '2828711936' });

    const recorded = await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'server',
      error,
      digest: '2828711936',
      routeType: 'render',
      routePath: '/(app)/companies/page',
      path: '/companies',
    });

    expect(recorded).toMatchObject({ reference: referenceFromDigest('2828711936'), stored: true });
    expect(recorded.at).toBeInstanceOf(Date);
    expect(await stored()).toEqual([
      {
        reference: referenceFromDigest('2828711936'),
        digest: '2828711936',
        source: 'server',
        routeType: 'render',
        routePath: '/(app)/companies/page',
        path: '/companies',
        name: 'Error',
        // Postgres's reason, without the value it quotes; the SQL apart, without its values.
        message: 'invalid input syntax for type uuid: "[redacted]"',
        code: '22P02',
        query: 'select "id" from "user" where "id" = $1',
        // Where the query ran, from this test, without the message and its values.
        stack: expect.stringContaining(
          '\nat async failedQuery (src/server/app-errors.int.test.ts:',
        ),
        userId: null,
      },
    ]);
    expect(warn).toHaveBeenCalledWith(
      `App error ${recorded.reference}: server render /(app)/companies/page (digest 2828711936)`,
    );
    expect(JSON.stringify([warn.mock.calls, await stored()])).not.toContain('jane');
  });

  it('stores who was signed in, and the same error again under the same reference', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const userId = await createUser(db, 'jane@adiutor.test');
    const report = {
      source: 'server' as const,
      error: new Error('SMTP server refused the message'),
      digest: '3496291841',
      routeType: 'action' as const,
      userId,
    };

    await recordAppError(fromIp(ctx, '203.0.113.1'), report);
    await recordAppError(fromIp(ctx, '203.0.113.1'), report);

    const rows = await stored();
    expect(rows).toHaveLength(2);
    rows.forEach((row) => {
      expect(row).toMatchObject({
        reference: referenceFromDigest('3496291841'),
        name: 'Error',
        message: 'SMTP server refused the message',
        userId,
      });
    });
  });

  it('keeps the path without its query string, and without the token of a secret link', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'browser',
      error: { name: 'TypeError', message: 'x is undefined' },
      path: '/admin/users?q=jane%40adiutor.test#results',
    });
    await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'server',
      error: new Error('x'),
      path: '/invite/adiutor-tests-secret-token?from=email',
    });

    expect((await stored()).map(({ path }) => path).sort()).toEqual([
      '/admin/users',
      '/invite/[token]',
    ]);
    expect(recordedPath('/join/adiutor-tests-secret-token/more')).toBe('/join/[token]/more');
    expect(recordedPath('/answer/adiutor-tests-secret-token/approve')).toBe(
      '/answer/[token]/approve',
    );
    expect(recordedPath('/mail/adiutor-tests-secret-token')).toBe('/mail/[token]');
    expect(recordedPath('/api/auth/reset-password/adiutor-tests-secret-token?callbackURL=/')).toBe(
      '/api/auth/reset-password/[token]',
    );
    expect(recordedPath('?q=only')).toBeNull();
    expect(recordedPath(null)).toBeNull();
  });

  it('logs and stores one line, whatever line breaks the report carries', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const forged = 'App error 7KQ2-M9XD: server render /(app)/admin/users/page';

    const recorded = await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'browser',
      error: { name: 'Type\nError', message: `x is undefined\r\n${forged}\u0000` },
      digest: `12\n${forged}`,
      routePath: `/(app)/dashboard/page\r\n${forged}`,
      path: `/dashboard\n${forged}`,
    });

    const lines = warn.mock.calls.map(([line]) => String(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^App error [2-9A-Z]{4}-[2-9A-Z]{4}: browser /);
    expect(hasControlCharacter(defined(lines[0], 'the log line'))).toBe(false);
    expect(recorded.stored).toBe(true);
    expect(firstRow(await stored(), 'the stored error')).toMatchObject({
      digest: `12 ${forged}`,
      routePath: `/(app)/dashboard/page ${forged}`,
      path: `/dashboard ${forged}`,
      name: 'Type Error',
      message: `x is undefined ${forged}`,
    });
    expect(recordedPath('/dashboard\r\n\t/admin')).toBe('/dashboard /admin');
    expect(recordedPath('\n')).toBeNull();
  });

  it('keeps where a server or job error happened, and no stack for a browser error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const thrown = new TypeError("Cannot read properties of undefined (reading 'role')");

    await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'server',
      error: thrown,
      digest: '21',
    });
    await recordAppError(ctx, { source: 'job', error: thrown, routePath: 'retention' });
    await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'browser',
      error: thrown,
      path: '/dashboard',
    });

    const stacks = new Map((await stored()).map((row) => [row.source, row.stack]));
    const server = defined(stacks.get('server'), 'the server stack');
    const frames = server.split('\n');
    expect(frames.every((frame) => frame.startsWith('at '))).toBe(true);
    // Relative to the app's folder: no server or home folder is stored.
    expect(frames[0]).toMatch(/^at src\/server\/app-errors\.int\.test\.ts:\d+:\d+$/);
    expect(server).not.toContain(process.cwd());
    expect(server).not.toContain('Cannot read');
    expect(stacks.get('job')).toBe(server);
    expect(stacks.get('browser')).toBeNull();
  });

  it('stores an error whose stack isn’t text, without a stack', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A library's `prepareStackTrace` can leave call sites in `stack` instead of text.
    const callSites = new Error('stack of call sites');
    Object.defineProperty(callSites, 'stack', { value: ['at run (/app/src/a.ts:1:1)'] });

    await recordAppError(ctx, { source: 'job', error: callSites, routePath: 'retention' });

    expect((await stored()).map((row) => [row.message, row.stack])).toEqual([
      ['stack of call sites', null],
    ]);
  });

  it('keeps the name of a missing column, which the query quotes', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = await db
      .execute(sql`select "nope" from "user" where "email" = ${'jane@adiutor.test'}`)
      .then(
        () => null,
        (failed: unknown) => failed,
      );

    await recordAppError(fromIp(ctx, '203.0.113.1'), { source: 'server', error, digest: '18' });

    expect(firstRow(await stored(), 'the stored error')).toMatchObject({
      message: 'column "nope" does not exist',
      code: '42703',
      query: 'select "nope" from "user" where "email" = $1',
    });
  });

  it('stores only the SQL of a failed query without a cause, and cuts a long one with a mark', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const columns = Array.from({ length: 400 }, (_, index) => `"column_${index}"`).join(', ');

    await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'server',
      error: new DrizzleQueryError(`select ${columns} from "task" where "id" = $1`, ['jane']),
      digest: '17',
    });

    const row = firstRow(await stored(), 'the stored error');
    expect(row).toMatchObject({ name: 'Error', message: 'Failed query', code: null });
    const query = defined(row.query, 'the query');
    // Within the limit: a space just before the mark goes, so it may be one shorter.
    expect(query.length).toBeLessThanOrEqual(ERROR_QUERY_MAX_LENGTH);
    expect(query.length).toBeGreaterThan(ERROR_QUERY_MAX_LENGTH - 2);
    expect(query.startsWith('select "column_0", "column_1"')).toBe(true);
    expect(query.endsWith('…')).toBe(true);
    expect(JSON.stringify(row)).not.toContain('jane');
  });

  it('gives a browser error a reference of its own and shortens a long message', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const recorded = await recordAppError(fromIp(ctx, '203.0.113.1'), {
      source: 'browser',
      error: { name: null, message: 'x'.repeat(900) },
      path: '/dashboard',
    });

    expect(recorded.reference).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    const row = firstRow(await stored(), 'the stored error');
    expect(row).toMatchObject({
      reference: recorded.reference,
      digest: null,
      name: null,
      code: null,
      query: null,
    });
    // Cut within the limit, with a mark that there was more.
    expect(row.message).toBe(`${'x'.repeat(ERROR_MESSAGE_MAX_LENGTH - 1)}…`);
    expect(warn).toHaveBeenCalledWith(`App error ${recorded.reference}: browser /dashboard`);
  });

  it('stores at most so many per IP address an hour, and still logs the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { limit } = RATE_LIMITS.appErrorsPerIp;
    const report = { source: 'browser' as const, error: { message: 'x' }, path: '/dashboard' };

    await inSequence(Array.from({ length: limit }), () =>
      recordAppError(fromIp(ctx, '203.0.113.66'), report),
    );
    const over = await recordAppError(fromIp(ctx, '203.0.113.66'), report);
    await recordAppError(fromIp(ctx, '203.0.113.1'), report);

    expect(over).toMatchObject({ stored: false });
    expect(warn).toHaveBeenCalledWith(`App error ${over.reference}: browser /dashboard`);
    // The limit's IP address got its limit's worth; another one isn't affected.
    expect(await stored()).toHaveLength(limit + 1);
    expect((await stored()).map(({ reference }) => reference)).not.toContain(over.reference);
  });

  it('stores every error of a background job, which has no IP address to limit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { limit } = RATE_LIMITS.appErrorsPerIp;
    const report = { source: 'job' as const, error: new Error('x'), routePath: 'retention' };

    await inSequence(Array.from({ length: limit + 2 }), () => recordAppError({ db }, report));

    expect(await stored()).toHaveLength(limit + 2);
  });
});
