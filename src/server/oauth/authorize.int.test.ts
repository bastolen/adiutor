/**
 * @file Integration tests for the consent page's checks and answers (OAuth
 * for registered apps, decision 0086): faults the page shows never send
 * anyone anywhere, other faults go back to the app with its `state` and the
 * issuer; allowing makes a connection for the chosen lifetime, audited and
 * told to the person, and is refused while signed in as someone, without a
 * recent confirmation and past the most connections; cancelling tells the app.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { oauthApp, oauthGrant } from '@/db/schema';
import { MAX_CONNECTIONS_PER_USER } from '@/lib/oauth';

import {
  actorFor,
  auditEvents,
  enableTwoFactor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { removeApp } from './apps';
import { approveApp, checkAuthorizeRequest, denyApp } from './authorize';
import {
  allow,
  authorizeParams,
  ctx,
  db,
  freshClient,
  noticesFor,
  pkce,
  REDIRECT_URI,
  registerApp,
} from './test-helpers';

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

describe('checkAuthorizeRequest', () => {
  it('asks the person about a request it may answer', async () => {
    const { app } = await registerApp();
    const person = await freshClient();
    const pair = pkce();

    const check = await checkAuthorizeRequest(
      ctx,
      person,
      authorizeParams(app, pair, { scope: undefined }),
    );

    expect(check).toEqual({
      kind: 'ask',
      request: {
        app: { id: app.id, name: 'Adiutor Tests Sync', company: null },
        redirectUri: REDIRECT_URI,
        scopes: ['read'],
        state: 'adiutor-tests-state',
        codeChallenge: pair.challenge,
      },
    });
  });

  it('shows the fault, sending nobody anywhere, for an unknown app, another address or the API off', async () => {
    const { app, admin } = await registerApp();
    const person = await freshClient();
    const pair = pkce();

    expect(
      await checkAuthorizeRequest(
        ctx,
        person,
        authorizeParams(app, pair, { clientId: 'not-an-id' }),
      ),
    ).toEqual({ kind: 'refused', reason: 'app' });
    expect(
      await checkAuthorizeRequest(
        ctx,
        person,
        authorizeParams(app, pair, { redirectUri: 'https://adiutor.test/oauth/callback/other' }),
      ),
    ).toEqual({ kind: 'refused', reason: 'redirect' });
    await saveSettings(db, { 'api.enabled': false });
    expect(await checkAuthorizeRequest(ctx, person, authorizeParams(app, pair))).toEqual({
      kind: 'refused',
      reason: 'off',
    });
    await saveSettings(db, { 'api.enabled': true });
    await removeApp(ctx, admin, app.id);
    expect(await checkAuthorizeRequest(ctx, person, authorizeParams(app, pair))).toEqual({
      kind: 'refused',
      reason: 'app',
    });
  });

  it('takes a loopback address on any port', async () => {
    const { app } = await registerApp('public', { redirectUris: ['http://127.0.0.1/callback'] });
    const person = await freshClient();

    const check = await checkAuthorizeRequest(
      ctx,
      person,
      authorizeParams(app, pkce(), { redirectUri: 'http://127.0.0.1:51234/callback' }),
    );

    expect(check.kind).toBe('ask');
  });

  it('sends other faults back to the app, with its state and the issuer', async () => {
    const { app } = await registerApp('confidential', { scopes: ['read'] });
    const person = await freshClient();
    const pair = pkce();
    /**
     * The error a request goes back with.
     *
     * @param values - The parameters that differ.
     * @returns The `error`, `state` and `iss` it's sent back with.
     */
    const errorOf = async (values: Parameters<typeof authorizeParams>[2]) => {
      const check = await checkAuthorizeRequest(ctx, person, authorizeParams(app, pair, values));
      if (check.kind !== 'error') {
        throw new Error(`Expected an error, got ${check.kind}`);
      }
      const url = new URL(check.url);
      expect(url.origin + url.pathname).toBe(REDIRECT_URI);
      return Object.fromEntries(url.searchParams);
    };

    expect(await errorOf({ responseType: 'token' })).toEqual({
      error: 'unsupported_response_type',
      state: 'adiutor-tests-state',
      iss: ctx.baseUrl,
    });
    expect((await errorOf({ codeChallengeMethod: 'plain' })).error).toBe('invalid_request');
    expect((await errorOf({ codeChallenge: undefined })).error).toBe('invalid_request');
    expect((await errorOf({ scope: 'read write' })).error).toBe('invalid_scope');
    expect((await errorOf({ scope: 'admin' })).error).toBe('invalid_scope');
  });
});

describe('approveApp', () => {
  it('makes a connection for the chosen lifetime and sends the code back, audited and told', async () => {
    const { app } = await registerApp();
    const person = await freshClient();

    const { code, url } = await allow(person, app, pkce(), { lifetime: 'none' });

    expect(code).toMatch(/^[\w-]{43}$/);
    expect(url.searchParams.get('state')).toBe('adiutor-tests-state');
    expect(url.searchParams.get('iss')).toBe(ctx.baseUrl);
    const [connection] = await db
      .select({ scopes: oauthGrant.scopes, expiresAt: oauthGrant.expiresAt })
      .from(oauthGrant)
      .where(eq(oauthGrant.userId, person.id));
    expect(connection).toEqual({ scopes: ['read'], expiresAt: null });
    expect(
      await auditEvents(db, { action: 'oauth_grant_created', targetUserId: person.id }),
    ).toHaveLength(1);
    expect(await noticesFor(person.id)).toEqual([
      { kind: 'app_connected', appId: app.id, staffUserId: null },
    ]);
  });

  it('ends a fixed lifetime after its days', async () => {
    const { app } = await registerApp();
    const person = await freshClient();

    await allow(person, app, pkce(), { lifetime: '30' });

    const [connection] = await db
      .select({ expiresAt: oauthGrant.expiresAt })
      .from(oauthGrant)
      .where(eq(oauthGrant.userId, person.id));
    const days = ((connection?.expiresAt?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
  });

  it('refuses a lifetime it does not offer, and a request the page would refuse', async () => {
    const { app } = await registerApp();
    const person = await freshClient();

    await expect(approveApp(ctx, person, authorizeParams(app, pkce()), '7')).rejects.toMatchObject({
      code: 'invalid',
    });
    await expect(
      approveApp(
        ctx,
        person,
        authorizeParams(app, pkce(), { redirectUri: 'https://adiutor.test/x' }),
        '90',
      ),
    ).rejects.toMatchObject({ code: 'invalid' });
  });

  it('is refused while signed in as someone, and without a recent confirmation', async () => {
    const { app } = await registerApp();
    const person = await freshClient();
    const admin = await staffActor(db, 'platform_admin');
    const signedInAs: Actor = {
      ...person,
      signedInAs: {
        staffId: admin.id,
        staffName: admin.name,
        endsAt: new Date(Date.now() + 60_000),
        returnTo: '/admin/users',
        staffPermissions: [],
      },
    };

    await expect(
      approveApp(ctx, signedInAs, authorizeParams(app, pkce()), '90'),
    ).rejects.toMatchObject({ code: 'signed_in_as' });

    await enableTwoFactor(db, person.id);
    const unconfirmed = await actorFor(db, person.id, {
      confirmedAt: new Date(Date.now() - 60 * 60 * 1000),
      signedInAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    });
    await expect(
      approveApp(ctx, unconfirmed, authorizeParams(app, pkce()), '90'),
    ).rejects.toMatchObject({ code: 'confirmation_required' });
  });

  it('is refused past the most connections a person may have', async () => {
    const { app } = await registerApp();
    const person = await freshClient();
    await db.insert(oauthGrant).values(
      Array.from({ length: MAX_CONNECTIONS_PER_USER }, () => ({
        appId: app.id,
        userId: person.id,
        scopes: ['read' as const],
      })),
    );

    await expect(approveApp(ctx, person, authorizeParams(app, pkce()), '90')).rejects.toMatchObject(
      { code: 'invalid' },
    );
  });
});

describe('approveApp and a change to the app at the same moment', () => {
  it('waits for the change, then refuses a scope the app just lost', async () => {
    const { app } = await registerApp();
    const person = await freshClient();
    const request = { ...authorizeParams(app, pkce()), scope: 'read write' };
    const released = Promise.withResolvers<void>();
    const isLocked = Promise.withResolvers<void>();
    // A staff Admin's edit, holding the app's row while it narrows the app to Read.
    const edit = db.transaction(async (tx) => {
      await tx
        .select({ id: oauthApp.id })
        .from(oauthApp)
        .where(eq(oauthApp.id, app.id))
        .for('update');
      await tx
        .update(oauthApp)
        .set({ scopes: ['read'] })
        .where(eq(oauthApp.id, app.id));
      isLocked.resolve();
      await released.promise;
    });
    await isLocked.promise;

    const approving = approveApp(ctx, person, request, '90');
    // Long enough for the approval to reach the lock and wait there.
    await new Promise((resolve) => {
      setTimeout(resolve, 200);
    });
    released.resolve();
    await edit;

    await expect(approving).rejects.toMatchObject({ code: 'invalid' });
    expect(
      await db
        .select({ id: oauthGrant.id })
        .from(oauthGrant)
        .where(eq(oauthGrant.userId, person.id)),
    ).toEqual([]);
  });
});

describe('denyApp', () => {
  it('sends the person back, telling the app they did not allow it', async () => {
    const { app } = await registerApp();

    const { url } = await denyApp(ctx, await freshClient(), authorizeParams(app, pkce()));

    expect(Object.fromEntries(new URL(url).searchParams)).toEqual({
      error: 'access_denied',
      state: 'adiutor-tests-state',
      iss: ctx.baseUrl,
    });
  });
});
