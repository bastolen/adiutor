/**
 * @file Integration tests for the job that deletes expired sign-in data,
 * against the test database.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  heldMail,
  rateLimitBucket,
  requestReplyAddress,
  requestSignInLink,
  session,
  verification,
} from '@/db/schema';
import { hashToken } from '@/lib/sign-in/tokens';

import {
  createCompany,
  createSession,
  createUser,
  later,
  setupTestContext,
  storeRequest,
} from '../../../../tests/integration/helpers';
import { createRequestLink } from '../../auth/request-links';
import { createReplyAddress } from '../../requests';
import expiredSignInData from './expired-sign-in-data';

const { ctx, db } = setupTestContext();

describe('expired-sign-in-data', () => {
  it('removes expired values, ended request links, reply addresses expired 30 days, sessions and rate-limit windows only', async () => {
    const jane = await createUser(db, 'jane@adiutor.test');
    const past = new Date(Date.now() - 60_000);
    const longAgo = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    const future = new Date(Date.now() + 60_000);
    await db.insert(verification).values([
      { identifier: 'old', value: 'x', expiresAt: past },
      { identifier: 'new', value: 'x', expiresAt: future },
    ]);
    await createSession(db, jane, { expiresAt: past });
    const kept = await createSession(db, jane);
    await db.insert(rateLimitBucket).values([
      { key: 'old', count: 1, resetAt: past },
      { key: 'new', count: 1, resetAt: future },
    ]);
    // A link in an email about a request that ended, and one that still works.
    const { id: requestId } = await storeRequest(db, (await createCompany(db)).id);
    await createRequestLink(db, { userId: jane, requestId });
    await db.update(requestSignInLink).set({ expiresAt: past });
    await createRequestLink(db, { userId: jane, requestId });
    // A reply address that expired over 30 days ago, one that expired just now (kept, so a late
    // reply is told why), and one that still works.
    const old = await createReplyAddress(db, { userId: jane, requestId, asNote: false });
    const late = await createReplyAddress(db, { userId: jane, requestId, asNote: false });
    await createReplyAddress(db, { userId: jane, requestId, asNote: false });
    await db
      .update(requestReplyAddress)
      .set({ expiresAt: longAgo })
      .where(eq(requestReplyAddress.tokenHash, hashToken(old)));
    await db
      .update(requestReplyAddress)
      .set({ expiresAt: past })
      .where(eq(requestReplyAddress.tokenHash, hashToken(late)));

    // Held mails: one used and one expired over 30 days ago, one that expired just now (kept, so
    // its page still says so), one still waiting, one a stopped run left unfinished over an hour
    // ago, and one being held right now.
    /**
     * A held mail of Jane's that expires at a time.
     *
     * @param date - When it expires.
     * @returns Its row.
     */
    const ago = (date: Date) => ({
      userId: jane,
      kind: 'request' as const,
      title: 'The printer jams',
      body: 'Every second page.',
      expiresAt: date,
      heldAt: new Date(),
    });
    await db
      .insert(heldMail)
      .values([
        { ...ago(future), usedAt: longAgo },
        ago(longAgo),
        ago(past),
        ago(future),
        { ...ago(future), heldAt: null, createdAt: new Date(Date.now() - 61 * 60 * 1000) },
        { ...ago(future), heldAt: null },
      ]);

    await expect(expiredSignInData.run(ctx, { deadline: later })).resolves.toEqual({
      summary: {
        verifications: 1,
        requestLinks: 1,
        replyAddresses: 1,
        heldMails: 3,
        clearedHeldMails: 1,
        sessions: 1,
        rateLimits: 1,
      },
    });
    // The one that expired just now is kept without its title and text; those still waiting keep
    // theirs.
    const heldKept = await db
      .select({ title: heldMail.title, body: heldMail.body, expiresAt: heldMail.expiresAt })
      .from(heldMail);
    expect(heldKept).toHaveLength(3);
    for (const row of heldKept) {
      const cleared = row.expiresAt.getTime() < Date.now();
      expect(row.title === null && row.body === null).toBe(cleared);
      expect(row.title !== null && row.body !== null).toBe(!cleared);
    }
    expect(heldKept.filter((row) => row.title === null)).toHaveLength(1);
    expect(await db.select().from(requestSignInLink)).toHaveLength(1);
    expect(await db.select().from(requestReplyAddress)).toHaveLength(2);
    expect((await db.select().from(session)).map(({ id }) => id)).toEqual([kept]);
    expect(await db.select().from(verification)).toHaveLength(1);
    expect(await db.select().from(rateLimitBucket)).toHaveLength(1);
  });
});
