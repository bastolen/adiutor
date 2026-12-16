/**
 * @file The API's access tokens (decision 0081): a person makes them for
 * their own tools, sees those still in use and revokes them; staff Admins
 * see and revoke anyone's. A token is shown once, when it's made; only its
 * SHA-256 hash is kept. Making one is a lasting way in, so it needs a recent
 * confirmation, is rate-limited, recorded in the audit log and told to the
 * owner; so is a staff Admin's revoke.
 */
import { createHash, randomBytes } from 'node:crypto';

import { and, count, desc, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { apiToken, session, user } from '@/db/schema';
import {
  API_SCOPES,
  API_TOKEN_LIFETIMES,
  API_TOKEN_PREFIX,
  API_TOKEN_START_LENGTH,
  type ApiScope,
  MAX_API_TOKEN_NAME_LENGTH,
  MAX_API_TOKENS_PER_USER,
} from '@/lib/api-tokens';
import { mustSetUpMfa, needsFreshSignIn, needsRecentConfirmation } from '@/lib/authz/mfa';
import { firstRow } from '@/lib/defined';
import { idSchema } from '@/lib/validation';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import { queueSecurityNotice } from '../auth/security-notices';
import type { ServiceContext } from '../context';
import { notFoundError, parseId, ServiceError } from '../errors';
import { assertRateLimit, RATE_LIMITS } from '../rate-limit';
import { assertApiOn, readApiEnabled } from './setting';

/** An access token as its owner and staff Admins see it: never the token itself. */
export interface ApiTokenView {
  /** Its ID. */
  id: string;
  /** What its owner called it. */
  name: string;
  /** Its first characters, e.g. `ad_x7Kq`, to tell it apart. */
  start: string;
  /** What it may do. */
  scopes: ApiScope[];
  /** When it was made. */
  createdAt: Date;
  /** When it stops working. */
  expiresAt: Date;
  /** When it was last used, or `null` until it is. */
  lastUsedAt: Date | null;
}

/** What a new token is made with. */
export interface NewApiToken {
  /** Its name. */
  name: string;
  /** What it may do. */
  scopes: readonly string[];
  /** How many days it lasts (`API_TOKEN_LIFETIMES`), as a form sends it. */
  lifetimeDays: string | number;
}

/** A new token's fields, checked; each refusal is a whole sentence (`errors.api`). */
const newTokenSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'errors.api.name' })
    .max(MAX_API_TOKEN_NAME_LENGTH, { error: 'errors.api.name' })
    // eslint-disable-next-line no-control-regex -- A name is one line of text: no control characters.
    .refine((name) => !/[\u0000-\u001f\u007f]/.test(name), { error: 'errors.api.name' }),
  scopes: z
    .array(z.enum(API_SCOPES, { error: 'errors.api.scopes' }))
    .min(1, { error: 'errors.api.scopes' })
    .transform((scopes) => API_SCOPES.filter((scope) => scopes.includes(scope))),
  lifetimeDays: z.coerce
    .number()
    .refine((days) => (API_TOKEN_LIFETIMES as readonly number[]).includes(days), {
      error: 'errors.api.lifetime',
    }),
});

/**
 * The hash a token is kept and looked up by.
 *
 * @param token - The token, as its owner sends it.
 * @returns Its SHA-256 hash, in hex.
 */
export function hashApiToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Makes a new token: the prefix and 32 random bytes in base64url.
 *
 * @returns The token.
 */
export function newApiToken(): string {
  return `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

/** The columns of {@link ApiTokenView}. */
const VIEW_COLUMNS = {
  id: apiToken.id,
  name: apiToken.name,
  start: apiToken.tokenStart,
  scopes: apiToken.scopes,
  createdAt: apiToken.createdAt,
  expiresAt: apiToken.expiresAt,
  lastUsedAt: apiToken.lastUsedAt,
};

/**
 * Whether a personal token is still in use: not revoked and not expired. An
 * app's tokens (decision 0086) are never listed, counted or revoked here:
 * they follow their connection.
 *
 * @param now - The current time.
 * @returns The condition.
 */
function inUse(now: Date) {
  return and(isNull(apiToken.grantId), isNull(apiToken.revokedAt), gt(apiToken.expiresAt, now));
}

/**
 * Lists a person's tokens that are still in use, newest first.
 *
 * @param ctx - Service context.
 * @param userId - Whose.
 * @returns The tokens.
 */
async function tokensOf(ctx: ServiceContext, userId: string): Promise<ApiTokenView[]> {
  return ctx.db
    .select(VIEW_COLUMNS)
    .from(apiToken)
    .where(and(eq(apiToken.userId, userId), inUse(new Date())))
    .orderBy(desc(apiToken.createdAt), desc(apiToken.id));
}

/**
 * Lists the actor's own tokens that are still in use, newest first. A staff
 * member signed in as the user reads them too, as on the user's page.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @returns The tokens.
 */
export async function listOwnApiTokens(ctx: ServiceContext, actor: Actor): Promise<ApiTokenView[]> {
  return tokensOf(ctx, actor.id);
}

/**
 * Lists a user's tokens that are still in use, for the user's page.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `users:manage` (staff Admins).
 * @param userId - The user.
 * @returns The tokens.
 * @throws {ServiceError} `forbidden`; `not_found` for an ID that isn't one.
 */
export async function listUserApiTokens(
  ctx: ServiceContext,
  actor: Actor,
  userId: string,
): Promise<ApiTokenView[]> {
  assertPermission(getGlobalPermissions(actor), 'users:manage');
  return tokensOf(ctx, parseId(userId));
}

/**
 * Makes an access token for the actor. It's refused while signed in as
 * someone, while the API is off, without a confirmation with the second step
 * from the last 15 minutes (or, without a second step, a sign-in from the
 * last hour), past the rate limit and past `MAX_API_TOKENS_PER_USER` tokens
 * in use, and for someone whose role requires MFA they haven't set up. The
 * owner is told by a security notice that names the device.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param input - The token's name, scopes and lifetime.
 * @returns The token, shown this once, and how it's listed.
 * @throws {ServiceError} `signed_in_as`; `invalid` while the API is off, for a field it refuses
 *   (`errors.api.*`) and past the most tokens; `confirmation_required`; `forbidden`
 *   (`errors.signIn.sessionNotFresh`); `rate_limited`.
 */
export async function createApiToken(
  ctx: ServiceContext,
  actor: Actor,
  input: NewApiToken,
): Promise<{ token: string; view: ApiTokenView }> {
  assertNotSignedInAs(actor);
  assertApiOn(await readApiEnabled(ctx.db));
  // A token of someone whose role requires MFA they haven't set up would be refused anyway.
  if (mustSetUpMfa(actor)) {
    throw new ServiceError('forbidden', 'errors.api.mfaRequired');
  }
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.api.confirmationRequired');
  }
  if (needsFreshSignIn(actor)) {
    throw new ServiceError('forbidden', 'errors.signIn.sessionNotFresh');
  }
  const fields = newTokenSchema.parse(input);
  await assertRateLimit(ctx, `api-tokens:user:${actor.id}`, RATE_LIMITS.apiTokensPerUser);
  const token = newApiToken();
  const now = new Date();
  const { view, auditEventId } = await ctx.db.transaction(async (tx) => {
    // The owner's row is locked first, so tokens made at once take turns and can't pass the cap.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, actor.id)).for('update');
    const [{ inUse: used } = { inUse: 0 }] = await tx
      .select({ inUse: count() })
      .from(apiToken)
      .where(and(eq(apiToken.userId, actor.id), inUse(now)));
    if (used >= MAX_API_TOKENS_PER_USER) {
      throw new ServiceError('invalid', 'errors.api.tooMany', { count: MAX_API_TOKENS_PER_USER });
    }
    // How the session that makes it passed its second step, for a later promotion to a role that
    // requires MFA (`withMfaPromotion`), which revokes it when that doesn't count.
    const sessionId = idSchema.safeParse(actor.sessionId);
    const [made] = sessionId.success
      ? await tx
          .select({ mfaVerified: session.mfaVerified, mfaMethod: session.mfaMethod })
          .from(session)
          .where(eq(session.id, sessionId.data))
      : [];
    const added = firstRow(
      await tx
        .insert(apiToken)
        .values({
          userId: actor.id,
          name: fields.name,
          tokenHash: hashApiToken(token),
          tokenStart: token.slice(0, API_TOKEN_START_LENGTH),
          scopes: fields.scopes,
          expiresAt: new Date(now.getTime() + fields.lifetimeDays * 24 * 60 * 60 * 1000),
          mfaVerified: made?.mfaVerified ?? false,
          mfaMethod: made?.mfaVerified ? (made.mfaMethod ?? null) : null,
        })
        .returning(VIEW_COLUMNS),
      'the added access token',
    );
    const eventId = await recordEvent(
      ctx,
      {
        action: 'api_token_created',
        actorUserId: actor.id,
        targetUserId: actor.id,
        details: {
          token: added.id,
          name: added.name,
          scopes: added.scopes,
          expiresAt: added.expiresAt.toISOString(),
        },
      },
      tx,
    );
    return { view: added, auditEventId: eventId };
  });
  await queueSecurityNotice(ctx.db, actor.id, 'api_token_created', { auditEventId });
  return { token, view };
}

/**
 * Revokes a token: its owner may always, and staff Admins (`users:manage`)
 * anyone's, which the owner is told of. Revoking one that's revoked or
 * expired already changes nothing. Its row is kept, with who revoked it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user.
 * @param tokenId - The token's ID.
 * @returns Whether it was revoked now.
 * @throws {ServiceError} `signed_in_as`; `not_found` for a token that isn't the actor's (unless
 *   they're a staff Admin) or doesn't exist.
 */
export async function revokeApiToken(
  ctx: ServiceContext,
  actor: Actor,
  tokenId: string,
): Promise<{ revoked: boolean }> {
  assertNotSignedInAs(actor);
  const id = parseId(tokenId);
  const managesUsers = getGlobalPermissions(actor).has('users:manage');
  const result = await ctx.db.transaction(async (tx) => {
    const [found] = await tx
      .select({ userId: apiToken.userId, name: apiToken.name })
      .from(apiToken)
      .where(eq(apiToken.id, id))
      .for('update');
    if (!found || (found.userId !== actor.id && !managesUsers)) {
      throw notFoundError();
    }
    const now = new Date();
    const updated = await tx
      .update(apiToken)
      .set({ revokedAt: now, revokedBy: actor.id })
      .where(and(eq(apiToken.id, id), inUse(now)))
      .returning({ id: apiToken.id });
    if (updated.length === 0) {
      return { revoked: false, ownerId: found.userId };
    }
    await recordEvent(
      ctx,
      {
        action: 'api_token_revoked',
        actorUserId: actor.id,
        targetUserId: found.userId,
        details: { token: id, name: found.name },
      },
      tx,
    );
    return { revoked: true, ownerId: found.userId };
  });
  if (result.revoked && result.ownerId !== actor.id) {
    await queueSecurityNotice(ctx.db, result.ownerId, 'api_token_revoked', {
      staffUserId: actor.id,
    });
  }
  return { revoked: result.revoked };
}
