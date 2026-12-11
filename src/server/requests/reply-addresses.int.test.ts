/**
 * @file Integration tests for reply addresses (replies by email): each email
 * gets its own, only the token's hash is stored, and a token is found only
 * while it works and only in its own form.
 */
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { requestReplyAddress } from '@/db/schema';
import { REPLY_TOKEN_PATTERN } from '@/lib/incoming-mail';
import { hashToken } from '@/lib/sign-in/tokens';

import { createCompany, createUser } from '../../../tests/integration/helpers';
import { createReplyAddress, findReplyAddress, noteReplyAddressUsed } from './reply-addresses';
import { db, storeRequest } from './test-helpers';

/**
 * A person and a request of their company.
 *
 * @returns Their IDs.
 */
async function aPersonAndRequest() {
  const company = await createCompany(db);
  const userId = await createUser(db, 'casey@adiutor.test');
  const { id: requestId } = await storeRequest(company.id);
  return { userId, requestId };
}

describe('createReplyAddress', () => {
  it('makes a new token for every email, storing only its hash, for 30 days', async () => {
    const about = await aPersonAndRequest();

    const first = await createReplyAddress(db, { ...about, asNote: false });
    const second = await createReplyAddress(db, { ...about, asNote: true });

    expect(first).toMatch(REPLY_TOKEN_PATTERN);
    expect(second).not.toBe(first);
    const rows = await db.select().from(requestReplyAddress);
    expect(rows.map(({ tokenHash }) => tokenHash).sort()).toEqual(
      [hashToken(first), hashToken(second)].sort(),
    );
    expect(JSON.stringify(rows)).not.toContain(first);
    const [row] = rows;
    const days = ((row?.expiresAt.getTime() ?? 0) - (row?.createdAt.getTime() ?? 0)) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });
});

describe('findReplyAddress', () => {
  it('finds the person, the request and what a reply becomes', async () => {
    const about = await aPersonAndRequest();
    const token = await createReplyAddress(db, { ...about, asNote: true });

    await expect(findReplyAddress(db, token)).resolves.toEqual({
      id: expect.any(String),
      ...about,
      asNote: true,
      expired: false,
    });
  });

  it('finds an expired one as expired, so a late reply is told why', async () => {
    const about = await aPersonAndRequest();
    const token = await createReplyAddress(db, { ...about, asNote: false });
    await db
      .update(requestReplyAddress)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(requestReplyAddress.tokenHash, hashToken(token)));

    await expect(findReplyAddress(db, token)).resolves.toMatchObject({ expired: true });
  });

  it('finds nothing for an unknown token or one in another form', async () => {
    const about = await aPersonAndRequest();
    const token = await createReplyAddress(db, { ...about, asNote: false });
    const unknown = '0123456789abcdef0123456789abcdef';

    await expect(findReplyAddress(db, unknown)).resolves.toBeNull();
    // A mail server may change an address's case; a token is only ever lowercase.
    await expect(findReplyAddress(db, token.toUpperCase())).resolves.toBeNull();
    await expect(findReplyAddress(db, `${token}x`)).resolves.toBeNull();
  });
});

describe('noteReplyAddressUsed', () => {
  it('notes when a reply to it was added', async () => {
    const about = await aPersonAndRequest();
    const token = await createReplyAddress(db, { ...about, asNote: false });
    const found = await findReplyAddress(db, token);
    if (!found) {
      throw new Error('The reply address wasn’t found.');
    }

    await noteReplyAddressUsed(db, found.id);

    const [row] = await db.select().from(requestReplyAddress);
    expect(row?.lastUsedAt).toBeInstanceOf(Date);
  });
});
