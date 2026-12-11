/**
 * @file Reply addresses (replies by email): each email about a request is
 * given one while incoming mail is set up, bound to the person it went to,
 * the request and whether a reply becomes an internal note. Only the token's
 * hash is stored; the token is in the email's reply address and `Message-ID`
 * and nowhere else. A reply to it is taken only from its person's own
 * address, and only through the services every change goes through, so it
 * stops working once they may no longer reply.
 */
import { randomBytes } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import type { DatabaseOrTransaction } from '@/db';
import { requestReplyAddress } from '@/db/schema';
import { REPLY_ADDRESS_DAYS, REPLY_TOKEN_PATTERN } from '@/lib/incoming-mail';
import { hashToken } from '@/lib/sign-in/tokens';

/** A reply address as a reply to it finds it. */
export interface FoundReplyAddress {
  /** Its row. */
  id: string;
  /** Whose replies it takes. */
  userId: string;
  /** The request a reply is added to. */
  requestId: string;
  /** Whether a reply becomes an internal note. */
  asNote: boolean;
  /** Whether it stopped working: a reply to it is refused, and its person told why. */
  expired: boolean;
}

/**
 * Makes a reply address for one email about a request. Each email gets its
 * own, good for {@link REPLY_ADDRESS_DAYS} days.
 *
 * @param db - Database client or transaction.
 * @param address - Whose replies it takes, the request, and what a reply becomes.
 * @param address.userId - The person the email goes to.
 * @param address.requestId - The request.
 * @param address.asNote - Whether a reply becomes an internal note.
 * @returns The token: 32 lowercase hex characters (128 random bits).
 */
export async function createReplyAddress(
  db: DatabaseOrTransaction,
  address: { userId: string; requestId: string; asNote: boolean },
): Promise<string> {
  const token = randomBytes(16).toString('hex');
  await db.insert(requestReplyAddress).values({
    ...address,
    tokenHash: hashToken(token),
    expiresAt: sql`now() + make_interval(days => ${REPLY_ADDRESS_DAYS})`,
  });
  return token;
}

/**
 * Finds the reply address a token names, also one that stopped working but
 * is still kept (`EXPIRED_REPLY_ADDRESS_DAYS`), so a late reply is refused
 * with a reason.
 *
 * @param db - Database client or transaction.
 * @param token - The token, as a reply's address gave it.
 * @returns The reply address, or `null` for a token that isn't one or an unknown one.
 */
export async function findReplyAddress(
  db: DatabaseOrTransaction,
  token: string,
): Promise<FoundReplyAddress | null> {
  if (!REPLY_TOKEN_PATTERN.test(token)) {
    return null;
  }
  const [found] = await db
    .select({
      id: requestReplyAddress.id,
      userId: requestReplyAddress.userId,
      requestId: requestReplyAddress.requestId,
      asNote: requestReplyAddress.asNote,
      expired: sql<boolean>`${requestReplyAddress.expiresAt} <= now()`,
    })
    .from(requestReplyAddress)
    .where(eq(requestReplyAddress.tokenHash, hashToken(token)));
  return found ?? null;
}

/**
 * Notes that a reply to a reply address was added, in the reply's transaction.
 *
 * @param db - The reply's transaction.
 * @param id - The reply address's row.
 */
export async function noteReplyAddressUsed(db: DatabaseOrTransaction, id: string): Promise<void> {
  await db
    .update(requestReplyAddress)
    .set({ lastUsedAt: sql`now()` })
    .where(eq(requestReplyAddress.id, id));
}
