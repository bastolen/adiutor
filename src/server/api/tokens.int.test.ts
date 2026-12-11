/**
 * @file Integration tests for the API's access tokens (decision 0081):
 * making one shows it once, keeps only its hash and tells the owner; it's
 * refused while the API is off, while signed in as someone, without a recent
 * confirmation or a fresh sign-in, for fields it refuses and past the most
 * tokens; the owner lists and revokes their tokens, staff Admins anyone's
 * (and the owner is told), and nobody else's. Which roles may do what is
 * also in the authorization matrix.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { apiToken, queuedJob } from '@/db/schema';
import { MAX_API_TOKENS_PER_USER } from '@/lib/api-tokens';

import {
  actorFor,
  auditEvents,
  createCompany,
  enableTwoFactor,
  inSequence,
  memberActor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { ctx, db } from './test-helpers';
import {
  createApiToken,
  hashApiToken,
  listOwnApiTokens,
  listUserApiTokens,
  revokeApiToken,
} from './tokens';

/** A token's fields, as the account page sends them. */
const NEW_TOKEN = { name: 'Reporting script', scopes: ['read'], lifetimeDays: '90' };

/**
 * A company user signed in a moment ago, without a second step: they may
 * make tokens without confirming.
 *
 * @returns The actor.
 */
async function freshClient(): Promise<Actor> {
  const found = await createCompany(db);
  const client = await memberActor(db, found.id, 'client');
  return actorFor(db, client.id, {});
}

/**
 * The security notices queued for a user.
 *
 * @param userId - The user.
 * @returns Each notice's kind, oldest first.
 */
async function noticesFor(userId: string): Promise<string[]> {
  const rows = await db
    .select({ payload: queuedJob.payload })
    .from(queuedJob)
    .where(
      and(eq(queuedJob.kind, 'security-notice'), sql`${queuedJob.payload}->>'userId' = ${userId}`),
    )
    .orderBy(asc(queuedJob.id));
  return rows.map(({ payload }) => String((payload as { kind: string }).kind));
}

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

describe('createApiToken', () => {
  it('shows the token once, keeps only its hash, and tells the owner', async () => {
    const client = await freshClient();

    const { token, view } = await createApiToken(ctx, client, NEW_TOKEN);

    expect(token).toMatch(/^ad_[\w-]{43}$/);
    expect(view).toMatchObject({
      name: 'Reporting script',
      scopes: ['read'],
      start: token.slice(0, 8),
    });
    const days = (view.expiresAt.getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThanOrEqual(90);
    const [stored] = await db.select().from(apiToken).where(eq(apiToken.id, view.id));
    expect(stored?.tokenHash).toBe(hashApiToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);
    expect(await listOwnApiTokens(ctx, client)).toEqual([view]);
    expect(
      await auditEvents(db, { action: 'api_token_created', actorUserId: client.id }),
    ).toHaveLength(1);
    expect(await noticesFor(client.id)).toEqual(['api_token_created']);
  });

  it('refuses while the API is off and while signed in as someone', async () => {
    const client = await freshClient();
    await saveSettings(db, { 'api.enabled': false });
    await expect(createApiToken(ctx, client, NEW_TOKEN)).rejects.toMatchObject({
      key: 'errors.api.off',
    });

    await saveSettings(db, { 'api.enabled': true });
    const signedInAs: Actor = {
      ...client,
      signedInAs: {
        staffId: client.id,
        staffName: 'Sam Lee',
        endsAt: new Date(Date.now() + 30 * 60_000),
        returnTo: '/dashboard',
        staffPermissions: [],
      },
    };
    await expect(createApiToken(ctx, signedInAs, NEW_TOKEN)).rejects.toMatchObject({
      code: 'signed_in_as',
    });
  });

  it('needs a recent confirmation with a second step, or a fresh sign-in without one', async () => {
    const admin = await staffActor(db, 'platform_admin');
    await enableTwoFactor(db, admin.id);
    const unconfirmed = await actorFor(db, admin.id, {});
    await expect(createApiToken(ctx, unconfirmed, NEW_TOKEN)).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    const confirmed = await actorFor(db, admin.id, { confirmedAt: new Date() });
    await expect(createApiToken(ctx, confirmed, NEW_TOKEN)).resolves.toBeDefined();

    const found = await createCompany(db);
    const client = await memberActor(db, found.id, 'client');
    const stale = await actorFor(db, client.id, {
      signedInAt: new Date(Date.now() - 2 * 60 * 60_000),
    });
    await expect(createApiToken(ctx, stale, NEW_TOKEN)).rejects.toMatchObject({
      code: 'forbidden',
      key: 'errors.signIn.sessionNotFresh',
    });
  });

  it('refuses a missing name, no scope, an unknown scope and a lifetime it doesn’t offer', async () => {
    const client = await freshClient();
    const refusals = await inSequence(
      [
        { ...NEW_TOKEN, name: '  ' },
        { ...NEW_TOKEN, name: 'x'.repeat(101) },
        { ...NEW_TOKEN, name: 'two\nlines' },
        { ...NEW_TOKEN, scopes: [] },
        { ...NEW_TOKEN, scopes: ['admin'] },
        { ...NEW_TOKEN, lifetimeDays: '7' },
        { ...NEW_TOKEN, lifetimeDays: 'forever' },
      ],
      (input) =>
        createApiToken(ctx, client, input).then(
          () => 'made',
          () => 'refused',
        ),
    );
    expect(refusals.every((refusal) => refusal === 'refused')).toBe(true);
    expect(await listOwnApiTokens(ctx, client)).toEqual([]);
  });

  it('refuses past the most tokens in use, and counts no revoked one', async () => {
    const client = await freshClient();
    await db.insert(apiToken).values(
      Array.from({ length: MAX_API_TOKENS_PER_USER }, (_, index) => ({
        userId: client.id,
        name: `Token ${index}`,
        tokenHash: hashApiToken(`ad_filler-${client.id}-${index}`),
        tokenStart: 'ad_fill',
        scopes: ['read' as const],
        expiresAt: new Date(Date.now() + 86_400_000),
      })),
    );
    await expect(createApiToken(ctx, client, NEW_TOKEN)).rejects.toMatchObject({
      key: 'errors.api.tooMany',
    });
    const [first] = await listOwnApiTokens(ctx, client);
    await revokeApiToken(ctx, client, first?.id ?? '');
    await expect(createApiToken(ctx, client, NEW_TOKEN)).resolves.toBeDefined();
  });
});

describe('revokeApiToken', () => {
  it('lets the owner revoke their token, once, and keeps its row', async () => {
    const client = await freshClient();
    const { view } = await createApiToken(ctx, client, NEW_TOKEN);

    expect(await revokeApiToken(ctx, client, view.id)).toEqual({ revoked: true });
    expect(await revokeApiToken(ctx, client, view.id)).toEqual({ revoked: false });
    expect(await listOwnApiTokens(ctx, client)).toEqual([]);
    const [stored] = await db.select().from(apiToken).where(eq(apiToken.id, view.id));
    expect(stored?.revokedBy).toBe(client.id);
    expect(
      await auditEvents(db, { action: 'api_token_revoked', actorUserId: client.id }),
    ).toHaveLength(1);
    // Only the notice of making it: revoking your own is no news to you.
    expect(await noticesFor(client.id)).toEqual(['api_token_created']);
  });

  it('lets staff Admins see and revoke anyone’s, and tells the owner; nobody else', async () => {
    const client = await freshClient();
    const { view } = await createApiToken(ctx, client, NEW_TOKEN);
    const admin = await staffActor(db, 'platform_admin');
    const manager = await staffActor(db, 'manager');
    const colleague = await freshClient();

    await expect(listUserApiTokens(ctx, manager, client.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(revokeApiToken(ctx, manager, view.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(revokeApiToken(ctx, colleague, view.id)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(await listUserApiTokens(ctx, admin, client.id)).toEqual([view]);

    expect(await revokeApiToken(ctx, admin, view.id)).toEqual({ revoked: true });
    expect(await listUserApiTokens(ctx, admin, client.id)).toEqual([]);
    expect(await noticesFor(client.id)).toEqual(['api_token_created', 'api_token_revoked']);
  });
});
