/**
 * @file Integration tests for the token and revocation endpoints of OAuth
 * for registered apps (decision 0086): a code is exchanged once, with its
 * verifier and redirect address, for an hour's access token that `callerOf`
 * takes and a refresh token that works once; a code or refresh token sent
 * again ends the connection; every exchange checks the client, the API, the
 * person and the connection again; and an app revokes its own tokens.
 */
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { apiToken, oauthCode, oauthGrant, rateLimitBucket, user } from '@/db/schema';

import { saveSettings } from '../../../tests/integration/helpers';
import { callerOf, claimKey, describeCaller, keyState, listOwnApiTokens } from '../api';
import { removeApp } from './apps';
import answerRevokeRequest from './revoke';
import {
  allow,
  callToken,
  ctx,
  db,
  exchange,
  freshClient,
  noticesFor,
  pkce,
  REDIRECT_URI,
  registerApp,
  tokensOf,
} from './test-helpers';
import { answerTokenRequest } from './token';

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

/**
 * Connects a person to a new confidential app and gets the first tokens.
 *
 * @returns The app, its secret, the person, their connection and the tokens.
 */
async function connected() {
  const { app, secret, admin } = await registerApp();
  const person = await freshClient();
  const pair = pkce();
  const { code } = await allow(person, app, pair, { scope: 'read write' });
  const answer = await exchange(app, secret, code, pair);
  expect(answer.status).toBe(200);
  const [connection] = await db
    .select({ id: oauthGrant.id })
    .from(oauthGrant)
    .where(eq(oauthGrant.userId, person.id));
  return { app, secret, admin, person, connectionId: connection?.id ?? '', ...tokensOf(answer) };
}

/**
 * Who a call with an access token acts as, if anyone.
 *
 * @param access - The token.
 * @returns The caller, or `null`.
 */
function call(access: string) {
  return callerOf(ctx, `Bearer ${access}`);
}

describe('exchanging a code', () => {
  it('gives an access token for an hour, which acts as the person, and a refresh token', async () => {
    const { app, secret } = await registerApp();
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, app, pair, { scope: 'read write' });

    const answer = await exchange(app, secret, code, pair);

    expect(answer).toMatchObject({
      status: 200,
      body: { token_type: 'Bearer', expires_in: 3600, scope: 'read write' },
    });
    const { access, refresh } = tokensOf(answer);
    expect(access).toMatch(/^ad_[\w-]{43}$/);
    expect(refresh).toMatch(/^adr_[\w-]{43}$/);
    const caller = await call(access);
    expect(caller?.actor.id).toBe(person.id);
    expect(caller?.token).toMatchObject({
      scopes: ['read', 'write'],
      app: { id: app.id, name: 'Adiutor Tests Sync' },
    });
    expect(caller?.token.grantId).not.toBeNull();
    if (caller) {
      // `/me` names the app the token was given to.
      expect((await describeCaller(ctx, caller)).data.token.app).toEqual({
        name: 'Adiutor Tests Sync',
      });
    }
  });

  it('works for a public app with its client ID alone, and with Basic for a confidential one', async () => {
    const pub = await registerApp('public');
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, pub.app, pair);
    expect((await exchange(pub.app, null, code, pair)).status).toBe(200);

    const conf = await registerApp();
    const second = pkce();
    const { code: other } = await allow(person, conf.app, second);
    const basic = Buffer.from(`${conf.app.id}:${conf.secret ?? ''}`).toString('base64');
    const answer = await answerTokenRequest(
      ctx,
      new URLSearchParams({
        grant_type: 'authorization_code',
        code: other,
        redirect_uri: REDIRECT_URI,
        code_verifier: second.verifier,
      }),
      `Basic ${basic}`,
    );
    expect(answer.status).toBe(200);
  });

  it('refuses a client that does not prove itself', async () => {
    const { app, secret } = await registerApp();
    const pub = await registerApp('public');
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, app, pair);

    expect(await exchange(app, 'ads_wrong', code, pair)).toMatchObject({
      status: 401,
      body: { error: 'invalid_client' },
    });
    expect((await exchange(app, null, code, pair)).body.error).toBe('invalid_client');
    // A public app keeps no secret: one sent isn't it.
    expect((await exchange(pub.app, 'ads_anything', code, pair)).body.error).toBe('invalid_client');
    const basic = await answerTokenRequest(
      ctx,
      new URLSearchParams({ grant_type: 'authorization_code', code }),
      `Basic ${Buffer.from(`${app.id}:wrong`).toString('base64')}`,
    );
    expect(basic.headers['WWW-Authenticate']).toContain('Basic');
    // Still unused, so the app itself can exchange it.
    expect((await exchange(app, secret, code, pair)).status).toBe(200);
  });

  it('refuses a wrong verifier, another redirect address or an expired code', async () => {
    const { app, secret } = await registerApp();
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, app, pair);

    expect((await exchange(app, secret, code, pkce())).body.error).toBe('invalid_grant');
    expect(
      (
        await callToken(app, secret, {
          grant_type: 'authorization_code',
          code,
          redirect_uri: 'https://adiutor.test/elsewhere',
          code_verifier: pair.verifier,
        })
      ).body.error,
    ).toBe('invalid_grant');
    await db.update(oauthCode).set({ expiresAt: sql`now() - interval '1 second'` });
    expect((await exchange(app, secret, code, pair)).body.error).toBe('invalid_grant');
  });

  it('ends the connection when a code is sent a second time, and tells the person', async () => {
    const { app, secret } = await registerApp();
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, app, pair);
    const { access } = tokensOf(await exchange(app, secret, code, pair));

    expect((await exchange(app, secret, code, pair)).body.error).toBe('invalid_grant');

    expect(await call(access)).toBeNull();
    expect(await noticesFor(person.id)).toContainEqual(
      expect.objectContaining({ kind: 'app_token_reused', appId: app.id }),
    );
  });

  it('refuses another app, a missing parameter and an unknown grant type', async () => {
    const { app, secret } = await registerApp();
    const other = await registerApp();
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, app, pair);

    expect((await exchange(other.app, other.secret, code, pair)).body.error).toBe('invalid_grant');
    expect(
      (await callToken(app, secret, { grant_type: 'authorization_code', code })).body.error,
    ).toBe('invalid_request');
    expect((await callToken(app, secret, { grant_type: 'password' })).body.error).toBe(
      'unsupported_grant_type',
    );
  });
});

describe('refreshing', () => {
  it('gives new tokens once for each refresh token', async () => {
    const { app, secret, refresh } = await connected();

    const answer = await callToken(app, secret, {
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });

    expect(answer.status).toBe(200);
    const renewed = tokensOf(answer);
    expect(renewed.refresh).not.toBe(refresh);
    expect(await call(renewed.access)).not.toBeNull();
  });

  it('ends the connection when a used refresh token comes back, and tells the person', async () => {
    const { app, secret, person, access, refresh } = await connected();
    const renewed = tokensOf(
      await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh }),
    );

    const again = await callToken(app, secret, {
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });

    expect(again.body.error).toBe('invalid_grant');
    expect(await call(access)).toBeNull();
    expect(await call(renewed.access)).toBeNull();
    expect(
      (
        await callToken(app, secret, {
          grant_type: 'refresh_token',
          refresh_token: renewed.refresh,
        })
      ).body.error,
    ).toBe('invalid_grant');
    expect(await noticesFor(person.id)).toContainEqual(
      expect.objectContaining({ kind: 'app_token_reused', appId: app.id }),
    );
  });

  it('ends the connection for a used refresh token even past the connection’s limit', async () => {
    const { app, secret, person, refresh } = await connected();
    const renewed = tokensOf(
      await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh }),
    );
    const [connection] = await db
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(eq(oauthGrant.userId, person.id));
    // Someone filled the connection's limit, as one who holds a copy could.
    await db
      .insert(rateLimitBucket)
      .values({
        key: `oauth:connection:${connection?.id}`,
        count: 1000,
        resetAt: sql`now() + interval '1 hour'`,
      })
      .onConflictDoUpdate({
        target: rateLimitBucket.key,
        set: { count: 1000, resetAt: sql`now() + interval '1 hour'` },
      });

    // A refresh token that can still be used waits for the limit...
    const live = await callToken(app, secret, {
      grant_type: 'refresh_token',
      refresh_token: renewed.refresh,
    });
    expect(live.status).toBe(429);
    // ...but the used one still ends the connection, and the person is told.
    const reused = await callToken(app, secret, {
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });
    expect(reused.body.error).toBe('invalid_grant');
    expect(await noticesFor(person.id)).toContainEqual(
      expect.objectContaining({ kind: 'app_token_reused', appId: app.id }),
    );
  });

  it('gives fewer scopes when asked, never more', async () => {
    const { app, secret, refresh } = await connected();

    const narrower = await callToken(app, secret, {
      grant_type: 'refresh_token',
      refresh_token: refresh,
      scope: 'read',
    });
    expect(narrower.body.scope).toBe('read');

    const read = await connected();
    // `connected` allows both; one that allowed `read` only can't ask for `write`.
    await db
      .update(oauthGrant)
      .set({ scopes: ['read'] })
      .where(eq(oauthGrant.id, read.connectionId));
    expect(
      (
        await callToken(read.app, read.secret, {
          grant_type: 'refresh_token',
          refresh_token: read.refresh,
          scope: 'read write',
        })
      ).body.error,
    ).toBe('invalid_scope');
  });

  it('waits while the API is off, keeping the refresh token', async () => {
    const { app, secret, access, refresh } = await connected();
    await saveSettings(db, { 'api.enabled': false });

    const answer = await callToken(app, secret, {
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });

    expect(answer).toMatchObject({ status: 503, body: { error: 'temporarily_unavailable' } });
    expect(await call(access)).toBeNull();
    await saveSettings(db, { 'api.enabled': true });
    expect(
      (await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh }))
        .status,
    ).toBe(200);
  });
});

describe('what ends a connection', () => {
  it('a deactivated person', async () => {
    const { app, secret, person, access, refresh } = await connected();
    await db.update(user).set({ deactivatedAt: new Date() }).where(eq(user.id, person.id));

    expect(await call(access)).toBeNull();
    expect(
      (await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh })).body
        .error,
    ).toBe('invalid_grant');
  });

  it('the app being removed', async () => {
    const { app, secret, admin, access, refresh } = await connected();

    await removeApp(ctx, admin, app.id);

    expect(await call(access)).toBeNull();
    expect(
      (await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh })).body
        .error,
    ).toBe('invalid_client');
  });

  it('90 days without use, or the end the person chose', async () => {
    const idle = await connected();
    await db
      .update(oauthGrant)
      .set({ lastUsedAt: sql`now() - interval '91 days'` })
      .where(eq(oauthGrant.id, idle.connectionId));
    expect(await call(idle.access)).toBeNull();

    const ended = await connected();
    await db
      .update(oauthGrant)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(oauthGrant.id, ended.connectionId));
    expect(await call(ended.access)).toBeNull();
    expect(
      (
        await callToken(ended.app, ended.secret, {
          grant_type: 'refresh_token',
          refresh_token: ended.refresh,
        })
      ).body.error,
    ).toBe('invalid_grant');
  });

  it('notes each use, so a connection in use never ends unused', async () => {
    const { access, connectionId } = await connected();
    await db
      .update(oauthGrant)
      .set({ lastUsedAt: sql`now() - interval '89 days'` })
      .where(eq(oauthGrant.id, connectionId));

    await call(access);

    const [connection] = await db
      .select({ recent: sql<boolean>`${oauthGrant.lastUsedAt} > now() - interval '1 minute'` })
      .from(oauthGrant)
      .where(eq(oauthGrant.id, connectionId));
    expect(connection?.recent).toBe(true);
  });
});

describe('revoking', () => {
  it('ends the connection for a refresh token, and only the token for an access token', async () => {
    const first = await connected();
    /**
     * Revokes a token as the app.
     *
     * @param token - The token.
     * @returns The answer.
     */
    const revoke = (token: string) =>
      answerRevokeRequest(
        ctx,
        new URLSearchParams({
          client_id: first.app.id,
          client_secret: first.secret ?? '',
          token,
        }),
        null,
      );

    expect((await revoke(first.access)).status).toBe(200);
    expect(await call(first.access)).toBeNull();
    const renewed = tokensOf(
      await callToken(first.app, first.secret, {
        grant_type: 'refresh_token',
        refresh_token: first.refresh,
      }),
    );
    expect(await call(renewed.access)).not.toBeNull();

    expect((await revoke(renewed.refresh)).status).toBe(200);
    expect(await call(renewed.access)).toBeNull();
  });

  it('leaves another app’s token alone, and answers the same', async () => {
    const mine = await connected();
    const theirs = await connected();

    const answer = await answerRevokeRequest(
      ctx,
      new URLSearchParams({
        client_id: mine.app.id,
        client_secret: mine.secret ?? '',
        token: theirs.refresh,
      }),
      null,
    );

    expect(answer).toEqual({ status: 200, body: {}, headers: {} });
    expect(await call(theirs.access)).not.toBeNull();
  });
});

describe('Idempotency-Keys of an app', () => {
  it('count per connection, across the tokens it gets', async () => {
    const { app, secret, refresh, access } = await connected();
    const first = await call(access);
    const renewed = tokensOf(
      await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh }),
    );
    const second = await call(renewed.access);
    if (!first || !second) {
      throw new Error('Both tokens should act as the person');
    }

    await db.transaction((tx) =>
      claimKey(tx, { tokenId: first.token.id, grantId: first.token.grantId }, 'tests-key', 'hash'),
    );

    expect(
      await keyState(
        ctx,
        { tokenId: second.token.id, grantId: second.token.grantId },
        'tests-key',
        'hash',
      ),
    ).toEqual({ kind: 'inUse' });
  });
});

describe('personal tokens', () => {
  it('never list or count an app’s tokens', async () => {
    const { person } = await connected();

    const rows = await db
      .select({ grantId: apiToken.grantId })
      .from(apiToken)
      .where(eq(apiToken.userId, person.id));

    expect(rows).toHaveLength(1);
    expect(await listOwnApiTokens(ctx, person)).toEqual([]);
  });
});
