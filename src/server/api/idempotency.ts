/**
 * @file A change through the API sent again with its `Idempotency-Key`
 * counts once (decision 0082). The key is claimed by a row written in the
 * change's own transaction (through the service's `onStored`), so a change
 * that fails leaves none and a row always means the change was made; the
 * answer is noted on it once the change has answered. The same key with the
 * same body gets that answer again, with another body a refusal; two at once
 * meet at the row's unique index, which refuses the second. Rows are kept 24
 * hours (`IDEMPOTENCY_RETENTION_HOURS`, the `retention` job). A key counts
 * per personal token, and per connection for an app's tokens (decision
 * 0086), so a retry after the app got a new token still counts once.
 */
import { createHash } from 'node:crypto';

import { and, eq, type SQL, sql } from 'drizzle-orm';

import type { DatabaseTransaction } from '@/db';
import { apiIdempotency } from '@/db/schema';

import type { ServiceContext } from '../context';

/** How long a change's answer is kept for a call sent again. */
export const IDEMPOTENCY_RETENTION_HOURS = 24;

/**
 * How long a call that claimed its key may take to note its answer: until
 * then, the same call again is told it's still being made.
 */
const ANSWER_GRACE_SECONDS = 60;

/** A key: 1 to 255 visible ASCII characters. */
const KEY_PATTERN = /^[\x21-\x7e]{1,255}$/;

/** Whose keys a key is among: a personal token's, or an app's connection's. */
export interface KeyOwner {
  /** The token the call came with. */
  tokenId: string;
  /** The connection of an app's token, or `null` for a personal one. */
  grantId: string | null;
}

/**
 * Finds a key among its owner's.
 *
 * @param owner - Whose keys.
 * @param key - The key.
 * @returns The condition.
 */
function keyOf(owner: KeyOwner, key: string): SQL {
  return and(
    owner.grantId === null
      ? eq(apiIdempotency.tokenId, owner.tokenId)
      : eq(apiIdempotency.grantId, owner.grantId),
    eq(apiIdempotency.key, key),
  ) as SQL;
}

/** The answer a change gave, kept for the same call sent again. */
export interface KeptAnswer {
  /** Its HTTP status. */
  status: number;
  /** Its body; `null` for none. */
  body: unknown;
  /** Its `Location` header, if any. */
  location: string | null;
}

/** What's known of a key before the change runs. */
export type KeyState =
  | { kind: 'new' }
  | { kind: 'replay'; answer: KeptAnswer }
  /** The key was used for another call: another body, method or path. */
  | { kind: 'reused' }
  /** The call that claimed the key is still being made (its answer is due within a minute). */
  | { kind: 'inUse' }
  /** The change was made, but its answer wasn't noted (it failed or stopped afterwards). */
  | { kind: 'unanswered' };

/**
 * Whether a key is one the API takes.
 *
 * @param key - The `Idempotency-Key` header.
 * @returns Whether it's 1 to 255 visible ASCII characters.
 */
export function isIdempotencyKey(key: string): boolean {
  return KEY_PATTERN.test(key);
}

/**
 * What a call is, to tell a key used again for another one.
 *
 * @param method - Its method.
 * @param path - Its path, without the query.
 * @param body - Its body, as sent.
 * @returns The SHA-256 hash, in hex.
 */
export function callHash(method: string, path: string, body: string): string {
  return createHash('sha256').update(`${method}\n${path}\n${body}`).digest('hex');
}

/**
 * Looks up a key a token (or an app's connection) sent before. A key older
 * than {@link IDEMPOTENCY_RETENTION_HOURS} is gone, whether or not the
 * `retention` job has deleted it yet: it's deleted here, and the call counts
 * as new.
 *
 * @param ctx - Service context.
 * @param owner - Whose keys.
 * @param key - The key.
 * @param hash - The call's {@link callHash}.
 * @returns Whether it's new, its answer to send again, or why it can't be used.
 */
export async function keyState(
  ctx: ServiceContext,
  owner: KeyOwner,
  key: string,
  hash: string,
): Promise<KeyState> {
  const [kept] = await ctx.db
    .select({
      requestHash: apiIdempotency.requestHash,
      status: apiIdempotency.status,
      response: apiIdempotency.response,
      location: apiIdempotency.location,
      expired: sql<boolean>`${apiIdempotency.createdAt} < now() - make_interval(hours => ${IDEMPOTENCY_RETENTION_HOURS})`,
      recent: sql<boolean>`${apiIdempotency.createdAt} > now() - make_interval(secs => ${ANSWER_GRACE_SECONDS})`,
    })
    .from(apiIdempotency)
    .where(keyOf(owner, key));
  if (!kept) {
    return { kind: 'new' };
  }
  if (kept.expired) {
    await ctx.db.delete(apiIdempotency).where(keyOf(owner, key));
    return { kind: 'new' };
  }
  if (kept.requestHash !== hash) {
    return { kind: 'reused' };
  }
  if (kept.status === 0) {
    return { kind: kept.recent ? 'inUse' : 'unanswered' };
  }
  return {
    kind: 'replay',
    answer: { status: kept.status, body: kept.response, location: kept.location },
  };
}

/**
 * Claims a key in the change's transaction, before its answer is known
 * (status 0): a second call with the key at the same time meets the unique
 * index, and its change is rolled back.
 *
 * @param tx - The change's transaction.
 * @param owner - Whose keys.
 * @param key - The key.
 * @param hash - The call's {@link callHash}.
 */
export async function claimKey(
  tx: DatabaseTransaction,
  owner: KeyOwner,
  key: string,
  hash: string,
): Promise<void> {
  await tx.insert(apiIdempotency).values({
    tokenId: owner.tokenId,
    grantId: owner.grantId,
    key,
    requestHash: hash,
    status: 0,
  });
}

/**
 * Notes the answer a change gave on the key it claimed.
 *
 * @param ctx - Service context.
 * @param owner - Whose keys.
 * @param key - The key.
 * @param answer - The answer.
 */
export async function keepAnswer(
  ctx: ServiceContext,
  owner: KeyOwner,
  key: string,
  answer: KeptAnswer,
): Promise<void> {
  await ctx.db
    .update(apiIdempotency)
    .set({ status: answer.status, response: answer.body, location: answer.location })
    .where(keyOf(owner, key));
}

/**
 * The unique indexes two calls with the same key at once meet: per token, and per connection
 * for an app's tokens.
 */
export const IDEMPOTENCY_KEY_INDEXES = ['api_idempotency_key_idx', 'api_idempotency_grant_key_idx'];
