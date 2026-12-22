/**
 * @file Integration tests for the daily job that deletes what's kept only
 * for a while, a chunk at a time until its deadline, against the test
 * database.
 */
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  apiIdempotency,
  apiToken,
  appError,
  auditEvent,
  incomingMail,
  incomingMailAttempt,
  jobRun,
  oauthApp,
  oauthCode,
  oauthGrant,
  oauthRefreshToken,
  queuedJob,
  signInError,
  webhookDelivery,
} from '@/db/schema';

import {
  auditEvents,
  createCompany,
  createUser,
  later,
  setupTestContext,
  storeRequest,
  storeWebhook,
} from '../../../../tests/integration/helpers';
import retention, { chunkDeleteStatement, RETENTION_CHUNK_ROWS } from './retention';

const { ctx, db } = setupTestContext();

describe('retention', () => {
  it('removes audit events after a year', async () => {
    await db
      .insert(auditEvent)
      .values([{ action: 'sign_in', at: sql`now() - interval '400 days'` }, { action: 'sign_in' }]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { auditEvents: 1 },
    });
    expect(await auditEvents(db)).toHaveLength(1);
  });

  it('removes errors in the app after 7 days', async () => {
    await db.insert(appError).values([
      {
        reference: 'OLD2-OLD2',
        source: 'server',
        createdAt: sql`now() - interval '8 days'`,
      },
      { reference: 'NEW2-NEW2', source: 'browser', createdAt: sql`now() - interval '6 days'` },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { appErrors: 1 },
    });
    expect(
      (await db.select({ reference: appError.reference }).from(appError)).map(
        ({ reference }) => reference,
      ),
    ).toEqual(['NEW2-NEW2']);
  });

  it('removes sign-in errors after 7 days', async () => {
    await db.insert(signInError).values([
      { reference: 'OLD2-OLD2', code: 'state_mismatch', createdAt: sql`now() - interval '8 days'` },
      { reference: 'NEW2-NEW2', code: 'state_mismatch', createdAt: sql`now() - interval '6 days'` },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { signInErrors: 1 },
    });
    expect(
      (await db.select({ reference: signInError.reference }).from(signInError)).map(
        ({ reference }) => reference,
      ),
    ).toEqual(['NEW2-NEW2']);
  });

  it('removes the history of job runs after 30 days', async () => {
    await db.insert(jobRun).values([
      {
        job: 'retention',
        trigger: 'tick',
        startedAt: sql`now() - interval '31 days'`,
        status: 'succeeded',
      },
      { job: 'retention', trigger: 'tick', startedAt: sql`now()`, status: 'succeeded' },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { jobRuns: 1 },
    });
    expect(await db.select().from(jobRun)).toHaveLength(1);
  });

  it('deletes a chunk at a time: one per table once its deadline has passed, the rest before it', async () => {
    /**
     * Adds audit events older than a year.
     *
     * @param count - How many.
     */
    const oldEvents = async (count: number) => {
      await db.execute(
        sql`insert into audit_event (action, at) select 'sign_in', now() - interval '400 days' from generate_series(1, ${count})`,
      );
    };
    await oldEvents(RETENTION_CHUNK_ROWS + 1);
    await db.insert(appError).values({
      reference: 'OLD2-OLD2',
      source: 'server',
      createdAt: sql`now() - interval '8 days'`,
    });

    // Past its deadline, every table still gets one chunk.
    await expect(retention.run(ctx, { deadline: new Date(0) })).resolves.toMatchObject({
      summary: { auditEvents: RETENTION_CHUNK_ROWS, appErrors: 1 },
    });

    // Before it, the chunks go on until nothing is left.
    await oldEvents(RETENTION_CHUNK_ROWS);
    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { auditEvents: RETENTION_CHUNK_ROWS + 1 },
    });
    expect(await auditEvents(db)).toEqual([]);
  });

  it('plans a chunk in one pass even when the table is believed empty', async () => {
    // Emptied and vacuumed without giving its pages back: statistics say 0 rows.
    await db.execute(
      sql`insert into audit_event (action, at) select 'sign_in', now() - interval '400 days' from generate_series(1, ${RETENTION_CHUNK_ROWS + 1})`,
    );
    await db.execute(sql`delete from audit_event`);
    await db.execute(sql`vacuum (truncate off) audit_event`);
    await db.execute(
      sql`insert into audit_event (action, at) select 'sign_in', now() - interval '400 days' from generate_series(1, ${RETENTION_CHUNK_ROWS + 1})`,
    );

    const plan = await db.execute(
      sql`explain ${chunkDeleteStatement(auditEvent, auditEvent.id, sql`${auditEvent.at} < now() - interval '365 days'`)}`,
    );
    const lines = plan.rows.map((row) => String(row['QUERY PLAN'])).join('\n');
    expect(lines).toContain('InitPlan');
    expect(lines).not.toContain('Nested Loop');

    await expect(retention.run(ctx, { deadline: new Date(0) })).resolves.toMatchObject({
      summary: { auditEvents: RETENTION_CHUNK_ROWS },
    });
  });

  it('removes queued jobs 30 days after they were done, but never waiting ones', async () => {
    const longAgo = sql`now() - interval '31 days'`;
    await db.insert(queuedJob).values([
      { kind: 'adiutor-tests', status: 'succeeded', finishedAt: longAgo },
      { kind: 'adiutor-tests', status: 'failed', finishedAt: longAgo },
      { kind: 'adiutor-tests', status: 'succeeded', finishedAt: sql`now()` },
      { kind: 'adiutor-tests', status: 'queued', runAt: longAgo },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { queuedJobs: 2 },
    });
    expect(
      (await db.select({ status: queuedJob.status }).from(queuedJob)).map(({ status }) => status),
    ).toEqual(expect.arrayContaining(['succeeded', 'queued']));
    expect(await db.select().from(queuedJob)).toHaveLength(2);
  });

  it('removes deliveries to webhooks after 30 days, whatever their status', async () => {
    const company = await createCompany(db);
    const { id: requestId } = await storeRequest(db, company.id);
    const webhookId = await storeWebhook(db);
    const longAgo = sql`now() - interval '31 days'`;
    await db.insert(webhookDelivery).values([
      { webhookId, requestId, status: 'delivered', createdAt: longAgo },
      { webhookId, requestId, status: 'pending', createdAt: longAgo },
      { webhookId, test: true, status: 'failed', createdAt: longAgo },
      { webhookId, requestId, status: 'delivered' },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { webhookDeliveries: 3 },
    });
    expect(await db.select().from(webhookDelivery)).toHaveLength(1);
  });

  it('removes the notes of read mails after 60 days, while their reply address can’t be read', async () => {
    await db.insert(incomingMail).values([
      { mailHash: 'a'.repeat(64), outcome: 'added', createdAt: sql`now() - interval '61 days'` },
      { mailHash: 'b'.repeat(64), outcome: 'refused', createdAt: sql`now() - interval '59 days'` },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { incomingMails: 1 },
    });
    expect(await db.select({ outcome: incomingMail.outcome }).from(incomingMail)).toEqual([
      { outcome: 'refused' },
    ]);
  });

  it('removes the counts of tries at mails no longer tried after 7 days', async () => {
    await db.insert(incomingMailAttempt).values([
      { mailKey: 'a'.repeat(64), attempts: 2, lastAttemptAt: sql`now() - interval '8 days'` },
      { mailKey: 'b'.repeat(64), attempts: 1, lastAttemptAt: sql`now() - interval '6 days'` },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { mailAttempts: 1 },
    });
    expect(
      await db.select({ mailKey: incomingMailAttempt.mailKey }).from(incomingMailAttempt),
    ).toEqual([{ mailKey: 'b'.repeat(64) }]);
  });

  it('removes the answers kept for changes through the API after 24 hours', async () => {
    const ownerId = await createUser(db, 'owner@adiutor.test');
    const [token] = await db
      .insert(apiToken)
      .values({
        userId: ownerId,
        name: 'Tests',
        tokenHash: 'c'.repeat(64),
        tokenStart: 'ad_test',
        scopes: ['read', 'write'],
        expiresAt: sql`now() + interval '1 day'`,
      })
      .returning({ id: apiToken.id });
    const tokenId = token?.id ?? '';
    await db.insert(apiIdempotency).values([
      {
        tokenId,
        key: 'old',
        requestHash: 'd'.repeat(64),
        status: 201,
        createdAt: sql`now() - interval '25 hours'`,
      },
      {
        tokenId,
        key: 'new',
        requestHash: 'e'.repeat(64),
        status: 201,
        createdAt: sql`now() - interval '23 hours'`,
      },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { idempotencyKeys: 1 },
    });
    expect(await db.select({ key: apiIdempotency.key }).from(apiIdempotency)).toEqual([
      { key: 'new' },
    ]);
  });

  it('removes an app’s access tokens a week after they expire, and its codes and refresh tokens a day after they expire, used or not', async () => {
    const ownerId = await createUser(db, 'owner@adiutor.test');
    const [app] = await db
      .insert(oauthApp)
      .values({
        name: 'Adiutor Tests Sync',
        kind: 'public',
        scopes: ['read'],
        redirectUris: ['http://127.0.0.1/callback'],
      })
      .returning({ id: oauthApp.id });
    const [grant] = await db
      .insert(oauthGrant)
      .values({ appId: app?.id ?? '', userId: ownerId, scopes: ['read'] })
      .returning({ id: oauthGrant.id });
    const grantId = grant?.id ?? '';
    /**
     * An access token that expired a while ago.
     *
     * @param name - Its name, also its hash.
     * @param expired - How long ago it expired, as an interval.
     * @param ofApp - Whether it's the app's, or a personal one.
     * @returns Its row.
     */
    const token = (name: string, expired: string, ofApp = true) => ({
      userId: ownerId,
      grantId: ofApp ? grantId : null,
      name,
      tokenHash: name.padEnd(64, '0'),
      tokenStart: 'ad_test',
      scopes: ['read' as const],
      expiresAt: sql`now() - ${sql.raw(`interval '${expired}'`)}`,
    });
    await db
      .insert(apiToken)
      .values([
        token('old-app', '8 days'),
        token('new-app', '6 days'),
        token('old-personal', '8 days', false),
      ]);
    /**
     * The fields of a code or refresh token.
     *
     * @param used - How long ago it was used, or `null` for never.
     * @param expired - How long ago it expired (negative: in how long it will).
     * @returns The fields.
     */
    const secret = (used: string | null, expired: string) => ({
      grantId,
      expiresAt: sql`now() - ${sql.raw(`interval '${expired}'`)}`,
      usedAt: used === null ? null : sql`now() - ${sql.raw(`interval '${used}'`)}`,
    });
    await db.insert(oauthCode).values([
      {
        ...secret('26 hours', '25 hours'),
        codeHash: 'used-code',
        redirectUri: 'x',
        codeChallenge: 'y',
      },
      {
        ...secret(null, '25 hours'),
        codeHash: 'expired-code',
        redirectUri: 'x',
        codeChallenge: 'y',
      },
      {
        ...secret('23 hours', '-1 hour'),
        codeHash: 'recent-code',
        redirectUri: 'x',
        codeChallenge: 'y',
      },
    ]);
    await db.insert(oauthRefreshToken).values([
      // Used long ago but not yet expired: still known, so one sent again ends its connection.
      { ...secret('30 days', '-60 days'), tokenHash: 'used-refresh' },
      { ...secret(null, '-80 days'), tokenHash: 'live-refresh' },
      { ...secret('3 days', '25 hours'), tokenHash: 'expired-refresh' },
    ]);

    await expect(retention.run(ctx, { deadline: later })).resolves.toMatchObject({
      summary: { appTokens: 1, oauthCodes: 2, refreshTokens: 1 },
    });
    expect(
      (await db.select({ name: apiToken.name }).from(apiToken)).map(({ name }) => name).sort(),
    ).toEqual(['new-app', 'old-personal']);
    expect(await db.select({ hash: oauthCode.codeHash }).from(oauthCode)).toEqual([
      { hash: 'recent-code' },
    ]);
    expect(
      (await db.select({ hash: oauthRefreshToken.tokenHash }).from(oauthRefreshToken))
        .map(({ hash }) => hash)
        .sort(),
    ).toEqual(['live-refresh', 'used-refresh']);
    // The connection keeps its row.
    expect(await db.select({ id: oauthGrant.id }).from(oauthGrant)).toEqual([{ id: grantId }]);
  });
});
