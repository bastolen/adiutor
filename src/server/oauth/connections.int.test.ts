/**
 * @file Integration tests for people's connections to apps (OAuth for
 * registered apps, decision 0086): a person lists and disconnects their own,
 * a staff Admin anyone's (and the person is told), nobody else; a
 * disconnected app's tokens stop at once; the account rules end
 * connections with the account (deactivation, a role that requires MFA); and
 * an approval whose code was never exchanged neither shows nor counts.
 */
import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { oauthCode, oauthGrant } from '@/db/schema';
import { MAX_CONNECTIONS_PER_USER } from '@/lib/oauth';

import {
  actorFor,
  auditEvents,
  createCompany,
  memberActor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import { callerOf } from '../api';
import { revokeTokensOfDeactivated, revokeTokensWithoutMfa } from '../auth/access-tokens';
import { approveApp } from './authorize';
import {
  disconnect,
  endUnexchangedConnections,
  listOwnConnections,
  listUserConnections,
} from './connections';
import {
  allow,
  authorizeParams,
  ctx,
  db,
  exchange,
  freshClient,
  noticesFor,
  pkce,
  registerApp,
  tokensOf,
} from './test-helpers';

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

/**
 * Connects a person to a new app and gets its first access token.
 *
 * @param person - The person; a new one at a company by default.
 * @returns The app, the person and the access token.
 */
async function connect(person?: Awaited<ReturnType<typeof freshClient>>) {
  const { app, secret, admin } = await registerApp();
  const who = person ?? (await freshClient());
  const pair = pkce();
  const { code } = await allow(who, app, pair);
  const { access } = tokensOf(await exchange(app, secret, code, pair));
  return { app, admin, person: who, access };
}

describe('listing connections', () => {
  it('shows a person their own, and a staff Admin anyone’s', async () => {
    const { app, admin, person } = await connect();

    const own = await listOwnConnections(ctx, person);

    expect(own).toEqual([
      expect.objectContaining({
        appId: app.id,
        appName: 'Adiutor Tests Sync',
        company: null,
        scopes: ['read'],
      }),
    ]);
    expect(await listUserConnections(ctx, admin, person.id)).toEqual(own);
    const manager = await staffActor(db, 'manager');
    await expect(listUserConnections(ctx, manager, person.id)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});

describe('an approval whose code was never exchanged', () => {
  it('neither shows nor counts toward the most, and the retention job ends it', async () => {
    const { app } = await registerApp();
    const person = await freshClient();
    await allow(person, app, pkce());
    // Before its code expires it's an approval in progress, and shows.
    expect(await listOwnConnections(ctx, person)).toHaveLength(1);
    const [connection] = await db
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(eq(oauthGrant.userId, person.id));
    const connectionId = connection?.id ?? '';
    await db
      .update(oauthCode)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(oauthCode.grantId, connectionId));

    expect(await listOwnConnections(ctx, person)).toEqual([]);
    // A person with the most connections but one, plus the failed approval, may still allow one.
    await db.insert(oauthGrant).values(
      Array.from({ length: MAX_CONNECTIONS_PER_USER - 1 }, () => ({
        appId: app.id,
        userId: person.id,
        scopes: ['read' as const],
      })),
    );
    await expect(
      approveApp(ctx, person, authorizeParams(app, pkce()), '90'),
    ).resolves.toBeDefined();

    expect(await endUnexchangedConnections(ctx)).toBe(1);
    const [ended] = await db
      .select({ revokedAt: oauthGrant.revokedAt })
      .from(oauthGrant)
      .where(eq(oauthGrant.id, connectionId));
    expect(ended?.revokedAt).not.toBeNull();
    expect(
      await auditEvents(db, { action: 'oauth_grant_revoked', targetUserId: person.id }),
    ).toContainEqual(
      expect.objectContaining({
        details: expect.objectContaining({ connection: connectionId, reason: 'code_unused' }),
      }),
    );
    // Nothing was given out, so the person isn't told.
    expect(await noticesFor(person.id)).not.toContainEqual(
      expect.objectContaining({ kind: 'oauth_grant_revoked' }),
    );
    // Connections without a code (made before, or whose code is gone) and used ones stay.
    expect(await endUnexchangedConnections(ctx)).toBe(0);
  });
});

describe('disconnect', () => {
  it('ends the person’s own connection, and its tokens at once', async () => {
    const { person, access } = await connect();
    const [connection] = await listOwnConnections(ctx, person);

    await disconnect(ctx, person, connection?.id ?? '');

    expect(await callerOf(ctx, `Bearer ${access}`)).toBeNull();
    expect(await listOwnConnections(ctx, person)).toEqual([]);
    expect(await auditEvents(db, { action: 'oauth_grant_revoked' })).toEqual([
      expect.objectContaining({
        actorUserId: person.id,
        details: expect.objectContaining({ reason: 'owner' }),
      }),
    ]);
  });

  it('lets a staff Admin end anyone’s, telling the person', async () => {
    const { app, admin, person } = await connect();
    const [connection] = await listOwnConnections(ctx, person);

    await disconnect(ctx, admin, connection?.id ?? '');

    expect(await noticesFor(person.id)).toContainEqual({
      kind: 'app_disconnected',
      appId: app.id,
      staffUserId: admin.id,
    });
  });

  it('refuses someone else’s connection, as if it did not exist', async () => {
    const { person } = await connect();
    const [connection] = await listOwnConnections(ctx, person);
    const company = await createCompany(db);
    const colleague = await memberActor(db, company.id, 'admin');

    await expect(disconnect(ctx, colleague, connection?.id ?? '')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('the account rules', () => {
  it('end the connections of a deactivated account', async () => {
    const { person, access } = await connect();

    await db.transaction((tx) => revokeTokensOfDeactivated(ctx, tx, person.id));

    expect(await listOwnConnections(ctx, person)).toEqual([]);
    expect(await auditEvents(db, { action: 'oauth_grant_revoked' })).toEqual([
      expect.objectContaining({ details: expect.objectContaining({ reason: 'deactivated' }) }),
    ]);
    expect(await callerOf(ctx, `Bearer ${access}`)).toBeNull();
  });

  it('end connections approved without a second step once the role requires one', async () => {
    const company = await createCompany(db);
    const member = await memberActor(db, company.id, 'client');
    const person = await actorFor(db, member.id, {});
    await connect(person);

    await db.transaction((tx) =>
      revokeTokensWithoutMfa(ctx, tx, new Map([[person.id, 'company_admin']])),
    );

    expect(await listOwnConnections(ctx, person)).toEqual([]);
  });
});
