/**
 * @file Integration tests for registering apps (OAuth for registered apps,
 * decision 0086): a staff Admin adds an app, seeing a confidential app's
 * secret once and keeping only its hash; the fields are checked (redirect
 * addresses by kind); an edit keeps the kind and ends the connections that
 * held a scope the app lost; a renewed secret replaces the old one at once;
 * removing an app ends every connection. Each change is audited, and only
 * `staff:manage` may make it, never while signed in as someone.
 */
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { oauthApp } from '@/db/schema';

import {
  actorFor,
  auditEvents,
  enableTwoFactor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import { addApp, editApp, getApp, listApps, removeApp, renewAppSecret } from './apps';
import { hashOAuthSecret } from './secrets';
import {
  allow,
  callToken,
  ctx,
  db,
  exchange,
  freshClient,
  pkce,
  REDIRECT_URI,
  registerApp,
  tokensOf,
} from './test-helpers';

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

describe('addApp', () => {
  it('shows a confidential app’s secret once and keeps only its hash', async () => {
    const { app, secret, admin } = await registerApp();

    expect(secret).toMatch(/^ads_[\w-]{43}$/);
    expect(app).toMatchObject({
      name: 'Adiutor Tests Sync',
      kind: 'confidential',
      scopes: ['read', 'write'],
      redirectUris: [REDIRECT_URI],
      secretStart: secret?.slice(0, 8),
      connections: 0,
    });
    const [row] = await db
      .select({ secretHash: oauthApp.secretHash })
      .from(oauthApp)
      .where(eq(oauthApp.id, app.id));
    expect(row?.secretHash).toBe(hashOAuthSecret(secret ?? ''));
    expect(
      await auditEvents(db, { action: 'oauth_app_added', actorUserId: admin.id }),
    ).toHaveLength(1);
  });

  it('gives a public app no secret, and lets it use loopback and its own scheme', async () => {
    const { app, secret } = await registerApp('public', {
      redirectUris: ['http://127.0.0.1/callback', 'dev.adiutor.sync:/callback'],
    });

    expect(secret).toBeNull();
    expect(app.secretStart).toBeNull();
  });

  it('refuses fields it cannot take', async () => {
    const admin = await staffActor(db, 'platform_admin');
    const valid = {
      name: 'Adiutor Tests Sync',
      kind: 'confidential',
      scopes: ['read'],
      redirectUris: [REDIRECT_URI],
    };

    const refusals = await Promise.allSettled(
      [
        { ...valid, name: ' ' },
        { ...valid, kind: 'browser' },
        { ...valid, scopes: [] },
        { ...valid, scopes: ['admin'] },
      ].map((fields) => addApp(ctx, admin, fields)),
    );
    expect(refusals).toEqual(
      Array.from({ length: 4 }, () => ({ status: 'rejected', reason: expect.any(ZodError) })),
    );
    const addresses = await Promise.allSettled(
      [
        [],
        ['http://adiutor.test/callback'],
        ['https://adiutor.test/callback#top'],
        // Only an app on a device may use a scheme of its own.
        ['dev.adiutor.sync:/callback'],
      ].map((redirectUris) => addApp(ctx, admin, { ...valid, redirectUris })),
    );
    expect(addresses).toEqual(
      Array.from({ length: 4 }, () => ({
        status: 'rejected',
        reason: expect.objectContaining({ code: 'invalid' }),
      })),
    );
  });

  it('is for staff who manage the staff, never while signed in as someone', async () => {
    const manager = await staffActor(db, 'manager');
    const fields = {
      name: 'Adiutor Tests Sync',
      kind: 'public',
      scopes: ['read'],
      redirectUris: [REDIRECT_URI],
    };

    await expect(addApp(ctx, manager, fields)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(listApps(ctx, manager)).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('a recent confirmation', () => {
  it('is needed to add or change an app, or renew its secret, but not to remove it', async () => {
    const { app, admin } = await registerApp();
    await enableTwoFactor(db, admin.id);
    const unconfirmed = await actorFor(db, admin.id, {
      confirmedAt: new Date(Date.now() - 60 * 60 * 1000),
      signedInAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    });
    const fields = { name: app.name, scopes: app.scopes, redirectUris: app.redirectUris };
    const refused = { code: 'confirmation_required', key: 'errors.oauth.appConfirmationRequired' };

    await expect(
      addApp(ctx, unconfirmed, { ...fields, kind: 'confidential' }),
    ).rejects.toMatchObject(refused);
    await expect(editApp(ctx, unconfirmed, app.id, fields)).rejects.toMatchObject(refused);
    await expect(renewAppSecret(ctx, unconfirmed, app.id)).rejects.toMatchObject(refused);
    await expect(removeApp(ctx, unconfirmed, app.id)).resolves.toEqual({ disconnected: 0 });
  });
});

describe('editApp', () => {
  it('changes the fields but not the kind, and counts live connections', async () => {
    const { app, admin } = await registerApp();
    await allow(await freshClient(), app, pkce());

    const { app: edited } = await editApp(ctx, admin, app.id, {
      name: 'Adiutor Tests Sync 2',
      scopes: ['read', 'write'],
      redirectUris: [REDIRECT_URI, 'https://adiutor.test/other'],
    });

    expect(edited).toMatchObject({
      name: 'Adiutor Tests Sync 2',
      kind: 'confidential',
      redirectUris: [REDIRECT_URI, 'https://adiutor.test/other'],
      connections: 1,
    });
    expect(await auditEvents(db, { action: 'oauth_app_changed' })).toHaveLength(1);
    // The list and the app's page count them the same way.
    expect((await listApps(ctx, admin)).find(({ id }) => id === app.id)?.connections).toBe(1);
    expect((await getApp(ctx, admin, app.id)).connections).toBe(1);
  });

  it('ends only the connections that held a scope the app lost', async () => {
    const { app, secret, admin } = await registerApp();
    const reader = await freshClient();
    const writer = await freshClient();
    const readPair = pkce();
    const writePair = pkce();
    const { code: readCode } = await allow(reader, app, readPair);
    const { code: writeCode } = await allow(writer, app, writePair, { scope: 'read write' });
    const readTokens = tokensOf(await exchange(app, secret, readCode, readPair));
    const writeTokens = tokensOf(await exchange(app, secret, writeCode, writePair));

    const { app: edited, disconnected } = await editApp(ctx, admin, app.id, {
      name: app.name,
      scopes: ['read'],
      redirectUris: app.redirectUris,
    });

    expect(edited.connections).toBe(1);
    expect(disconnected).toBe(1);
    /**
     * Refreshes as the app.
     *
     * @param refresh - The refresh token.
     * @returns The answer.
     */
    const refreshAs = (refresh: string) =>
      callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh });
    expect((await refreshAs(readTokens.refresh)).status).toBe(200);
    expect((await refreshAs(writeTokens.refresh)).body.error).toBe('invalid_grant');
  });
});

describe('renewAppSecret', () => {
  it('replaces the secret at once', async () => {
    const { app, secret, admin } = await registerApp();
    const person = await freshClient();
    const pair = pkce();
    const { code } = await allow(person, app, pair);

    const { secret: renewed } = await renewAppSecret(ctx, admin, app.id);

    expect(renewed).not.toBe(secret);
    expect((await exchange(app, secret, code, pair)).body.error).toBe('invalid_client');
    expect((await exchange(app, renewed, code, pair)).status).toBe(200);
    expect(await auditEvents(db, { action: 'oauth_app_secret_renewed' })).toHaveLength(1);
  });

  it('refuses a public app, which keeps no secret', async () => {
    const { app, admin } = await registerApp('public');

    await expect(renewAppSecret(ctx, admin, app.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('removeApp', () => {
  it('ends every connection and leaves the app out of the list', async () => {
    const { app, admin } = await registerApp();
    await allow(await freshClient(), app, pkce());

    await removeApp(ctx, admin, app.id);

    expect((await listApps(ctx, admin)).map(({ id }) => id)).not.toContain(app.id);
    await expect(getApp(ctx, admin, app.id)).rejects.toMatchObject({ code: 'not_found' });
    expect(await auditEvents(db, { action: 'oauth_app_removed' })).toHaveLength(1);
    expect(await auditEvents(db, { action: 'oauth_grant_revoked' })).toEqual([
      expect.objectContaining({
        details: expect.objectContaining({ app: app.id, reason: 'app_removed' }),
      }),
    ]);
  });
});
