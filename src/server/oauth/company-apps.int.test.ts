/**
 * @file Integration tests for a company's own apps (decision 0106): its
 * Admins and staff Admins add, change and remove them, up to a limit of the
 * company's own, and see and disconnect who is connected; nobody finds them
 * through another company or the staff's list, nor the staff's apps through a
 * company. A staff app made staff-only ends other people's connections.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { company, membership, oauthApp, oauthCode, user } from '@/db/schema';
import { MAX_COMPANY_OAUTH_APPS, MAX_OAUTH_APPS } from '@/lib/oauth';

import {
  actorFor,
  atTheSameMoment,
  auditEvents,
  createCompany,
  enableTwoFactor,
  memberActor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import type { Actor } from '../actor';
import { revokeTokensOfDeactivated } from '../auth/access-tokens';
import { disconnectFromApp, listAppConnections } from './app-connections';
import {
  addApp,
  type AppView,
  editApp,
  getApp,
  listApps,
  type NewApp,
  removeApp,
  renewAppSecret,
  showsCompanyApps,
} from './apps';
import { listOwnConnections } from './connections';
import {
  allow,
  ctx,
  db,
  exchange,
  freshClient,
  noticesFor,
  pkce,
  REDIRECT_URI,
  registerApp,
} from './test-helpers';

/** What the tests' apps are added with. */
const FIELDS: NewApp = {
  name: 'Adiutor Tests Sync',
  kind: 'confidential',
  scopes: ['read', 'write'],
  redirectUris: [REDIRECT_URI],
};

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

/**
 * A company with an Admin, and an app the Admin added.
 *
 * @returns The company, its Admin, the app and its secret.
 */
async function companyApp() {
  const own = await createCompany(db, { name: 'Adiutor Tests' });
  const admin = await memberActor(db, own.id, 'admin');
  const { app, secret } = await addApp(ctx, admin, FIELDS, own.id);
  return { own, admin, app, secret };
}

/**
 * Someone at a company who connected its app, tokens and all.
 *
 * @param companyId - The company.
 * @param app - The app.
 * @param secret - Its secret.
 * @returns The person.
 */
async function connected(companyId: string, app: AppView, secret: string | null): Promise<Actor> {
  const colleague = await memberActor(db, companyId, 'client');
  const person = await actorFor(db, colleague.id, {});
  const pair = pkce();
  const { code } = await allow(person, app, pair);
  expect((await exchange(app, secret, code, pair)).status).toBe(200);
  return person;
}

describe('a company’s apps', () => {
  it('are added, changed, renewed and removed by its Admin, audited with the company', async () => {
    const { own, admin, app, secret } = await companyApp();

    expect(app).toMatchObject({ audience: 'company', companyId: own.id });
    expect(secret).toMatch(/^ads_/);
    const { app: edited } = await editApp(
      ctx,
      admin,
      app.id,
      // Whom it's for isn't theirs to change.
      { ...FIELDS, name: 'Adiutor Tests Sync 2', audience: 'everyone' },
      own.slug,
    );
    expect(edited).toMatchObject({
      name: 'Adiutor Tests Sync 2',
      audience: 'company',
      companyId: own.id,
    });
    expect((await renewAppSecret(ctx, admin, app.id, own.id)).secret).not.toBe(secret);
    expect((await listApps(ctx, admin, own.id)).map(({ id }) => id)).toEqual([app.id]);
    await removeApp(ctx, admin, app.id, own.id);
    expect(await listApps(ctx, admin, own.id)).toEqual([]);

    const events = await auditEvents(db, { actionLike: 'oauth_app_%' });
    expect(events.map(({ action, companyId }) => [action, companyId])).toEqual([
      ['oauth_app_added', own.id],
      ['oauth_app_changed', own.id],
      ['oauth_app_secret_renewed', own.id],
      ['oauth_app_removed', own.id],
    ]);
  });

  it('are found only through their company, and the staff’s only through the staff', async () => {
    const { own, admin, app } = await companyApp();
    const other = await createCompany(db);
    const otherAdmin = await memberActor(db, other.id, 'admin');
    const { app: staffApp, admin: staff } = await registerApp();
    const missing = { code: 'not_found' };

    expect((await listApps(ctx, staff)).map(({ id }) => id)).toEqual([staffApp.id]);
    // By another company's Admin, through their own company and through this one.
    for (const through of [other.id, own.id]) {
      // eslint-disable-next-line no-await-in-loop -- One company after another.
      await expect(getApp(ctx, otherAdmin, app.id, through)).rejects.toMatchObject(missing);
      // eslint-disable-next-line no-await-in-loop -- As above.
      await expect(editApp(ctx, otherAdmin, app.id, FIELDS, through)).rejects.toMatchObject(
        missing,
      );
      // eslint-disable-next-line no-await-in-loop -- As above.
      await expect(renewAppSecret(ctx, otherAdmin, app.id, through)).rejects.toMatchObject(missing);
      // eslint-disable-next-line no-await-in-loop -- As above.
      await expect(removeApp(ctx, otherAdmin, app.id, through)).rejects.toMatchObject(missing);
    }
    // The staff's app through a company, and the company's through the staff's list.
    await expect(editApp(ctx, admin, staffApp.id, FIELDS, own.id)).rejects.toMatchObject(missing);
    await expect(removeApp(ctx, admin, staffApp.id, own.id)).rejects.toMatchObject(missing);
    await expect(getApp(ctx, staff, app.id)).rejects.toMatchObject(missing);
    await expect(editApp(ctx, staff, app.id, FIELDS)).rejects.toMatchObject(missing);
    // A staff Admin manages it as the company's Admin does.
    expect((await getApp(ctx, staff, app.id, own.id)).id).toBe(app.id);
    await expect(removeApp(ctx, staff, app.id, own.id)).resolves.toEqual({ disconnected: 0 });
  });

  it('need a second step from the last 15 minutes to add, change or renew', async () => {
    const { own, admin, app } = await companyApp();
    await enableTwoFactor(db, admin.id);
    const unconfirmed = await actorFor(db, admin.id, {
      confirmedAt: new Date(Date.now() - 60 * 60 * 1000),
      signedInAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    });
    const refused = { code: 'confirmation_required' };

    await expect(addApp(ctx, unconfirmed, FIELDS, own.id)).rejects.toMatchObject(refused);
    await expect(editApp(ctx, unconfirmed, app.id, FIELDS, own.id)).rejects.toMatchObject(refused);
    await expect(renewAppSecret(ctx, unconfirmed, app.id, own.id)).rejects.toMatchObject(refused);
    await expect(removeApp(ctx, unconfirmed, app.id, own.id)).resolves.toEqual({ disconnected: 0 });
  });

  it('stop at a limit of the company’s own, also for two added at once', async () => {
    const { own, admin, app } = await companyApp();
    const row = {
      name: 'Adiutor Tests',
      kind: 'public' as const,
      scopes: ['read' as const],
      redirectUris: [REDIRECT_URI],
    };
    await db.insert(oauthApp).values(
      Array.from({ length: MAX_COMPANY_OAUTH_APPS - 2 }, () => ({
        ...row,
        audience: 'company' as const,
        companyId: own.id,
      })),
    );

    const both = await Promise.allSettled([
      addApp(ctx, admin, FIELDS, own.id),
      addApp(ctx, admin, FIELDS, own.id),
    ]);

    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(both.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: { key: 'errors.oauth.tooManyCompanyApps' },
    });
    // Another company, and the staff, have room of their own; a removed app makes room again.
    const other = await createCompany(db);
    await addApp(ctx, await memberActor(db, other.id, 'admin'), FIELDS, other.id);
    await registerApp();
    await removeApp(ctx, admin, app.id, own.id);
    await expect(addApp(ctx, admin, FIELDS, own.id)).resolves.toBeDefined();
  });

  it('don’t count toward the staff’s limit', async () => {
    const { own } = await companyApp();
    const row = {
      name: 'Adiutor Tests',
      kind: 'public' as const,
      scopes: ['read' as const],
      redirectUris: [REDIRECT_URI],
    };
    await db.insert(oauthApp).values(Array.from({ length: MAX_OAUTH_APPS - 1 }, () => row));

    const { admin: staff } = await registerApp();

    await expect(addApp(ctx, staff, FIELDS)).rejects.toMatchObject({
      key: 'errors.oauth.tooManyApps',
    });
    await expect(addApp(ctx, staff, FIELDS, own.id)).resolves.toBeDefined();
  });

  it('can’t be added to a deactivated company, but staff Admins still manage them', async () => {
    const { own, admin, app } = await companyApp();
    const staff = await staffActor(db, 'platform_admin');
    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, own.id));

    await expect(addApp(ctx, staff, FIELDS, own.id)).rejects.toMatchObject({
      key: 'errors.companyDeactivated',
    });
    await expect(listApps(ctx, admin, own.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(removeApp(ctx, staff, app.id, own.id)).resolves.toEqual({ disconnected: 0 });
  });

  it('can’t be changed by an Admin who loses the role at the same moment', async () => {
    const { own, admin, app } = await companyApp();

    const { second } = await atTheSameMoment(
      db,
      (tx) =>
        tx
          .update(membership)
          .set({ role: 'client' })
          .where(and(eq(membership.userId, admin.id), eq(membership.companyId, own.id))),
      () => renewAppSecret(ctx, admin, app.id, own.id),
    );

    expect(second).toMatchObject({ status: 'rejected', reason: { code: 'forbidden' } });
    expect((await auditEvents(db, { action: 'oauth_app_secret_renewed' })).length).toBe(0);
  });
});

describe('who is connected to a company’s app', () => {
  it('shows a company’s Admin names only, and staff Admins who they are too', async () => {
    const { own, admin, app, secret } = await companyApp();
    const person = await connected(own.id, app, secret);
    await db.update(user).set({ name: ' ' }).where(eq(user.id, person.id));
    const second = await connected(own.id, app, secret);
    const target = { company: own.id, app: app.id };

    const seen = await listAppConnections(ctx, admin, target);

    expect(seen.total).toBe(2);
    expect(seen.items.map(({ name, userId }) => [name, userId])).toEqual([
      [null, null],
      [second.name, null],
    ]);
    expect(JSON.stringify(seen)).not.toContain('@');
    const staff = await staffActor(db, 'platform_admin');
    const byStaff = await listAppConnections(ctx, staff, target, { sort: 'connected', dir: 'asc' });
    expect(byStaff.items.map(({ userId }) => userId)).toEqual([person.id, second.id]);
    expect(byStaff.items.map(({ you }) => you)).toEqual([false, false]);
  });

  it('is named with its company among its person’s connected apps', async () => {
    const { own, app, secret } = await companyApp();
    const person = await connected(own.id, app, secret);

    expect(await listOwnConnections(ctx, person)).toEqual([
      expect.objectContaining({ appId: app.id, company: 'Adiutor Tests' }),
    ]);
    // Not found any more once the company's deletion has started.
    await db.update(company).set({ deletionStartedAt: new Date() }).where(eq(company.id, own.id));
    expect(await listOwnConnections(ctx, person)).toEqual([]);
  });

  it('has its tab only while the API is on, for those who manage it', async () => {
    const admin = { permissions: new Set(['company:apps'] as const) };
    expect(await showsCompanyApps(ctx, admin)).toBe(true);
    expect(await showsCompanyApps(ctx, { permissions: new Set() })).toBe(false);
    await saveSettings(db, { 'api.enabled': false });
    expect(await showsCompanyApps(ctx, admin)).toBe(false);
  });

  it('has a connection ended by the company’s Admin, who is told without naming them', async () => {
    const { own, admin, app, secret } = await companyApp();
    const person = await connected(own.id, app, secret);
    const target = { company: own.id, app: app.id };
    const [connection] = (await listAppConnections(ctx, admin, target)).items;
    const id = connection?.id ?? '';

    expect(await disconnectFromApp(ctx, admin, { ...target, connection: id })).toEqual({
      disconnected: true,
    });
    expect(await disconnectFromApp(ctx, admin, { ...target, connection: id })).toEqual({
      disconnected: false,
    });

    expect((await listAppConnections(ctx, admin, target)).total).toBe(0);
    expect((await noticesFor(person.id)).slice(1)).toEqual([
      { kind: 'app_disconnected_by_company', appId: app.id, staffUserId: null },
    ]);
    expect(await auditEvents(db, { action: 'oauth_grant_revoked' })).toEqual([
      expect.objectContaining({
        actorUserId: admin.id,
        targetUserId: person.id,
        companyId: own.id,
        details: expect.objectContaining({ reason: 'company' }),
      }),
    ]);
  });

  it('has a connection ended by a staff Admin, whom the email names', async () => {
    const { own, app, secret } = await companyApp();
    const person = await connected(own.id, app, secret);
    const staff = await staffActor(db, 'platform_admin');
    const target = { company: own.id, app: app.id };
    const [connection] = (await listAppConnections(ctx, staff, target)).items;

    await disconnectFromApp(ctx, staff, { ...target, connection: connection?.id ?? '' });

    expect(await noticesFor(person.id)).toContainEqual({
      kind: 'app_disconnected',
      appId: app.id,
      staffUserId: staff.id,
    });
  });

  it('counts and lists the same people, without one whose app never came for its code', async () => {
    const { own, admin, app, secret } = await companyApp();
    await connected(own.id, app, secret);
    const colleague = await memberActor(db, own.id, 'client');
    await allow(await actorFor(db, colleague.id, {}), app, pkce());
    await db
      .update(oauthCode)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(isNull(oauthCode.usedAt));

    expect((await listAppConnections(ctx, admin, { company: own.id, app: app.id })).total).toBe(1);
    expect((await getApp(ctx, admin, app.id, own.id)).connections).toBe(1);
    expect((await editApp(ctx, admin, app.id, FIELDS, own.id)).app.connections).toBe(1);
  });

  it('is ended in turn with a deactivation of the person’s account', async () => {
    const { own, admin, app, secret } = await companyApp();
    const person = await connected(own.id, app, secret);
    const target = { company: own.id, app: app.id };
    const [connection] = (await listAppConnections(ctx, admin, target)).items;

    // The deactivation holds the person's row, then ends the connection, which must be free.
    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        await tx.select({ id: user.id }).from(user).where(eq(user.id, person.id)).for('update');
      },
      () => disconnectFromApp(ctx, admin, { ...target, connection: connection?.id ?? '' }),
      async (tx) => {
        await revokeTokensOfDeactivated(ctx, tx, person.id);
      },
    );

    expect(second).toEqual({ status: 'fulfilled', value: { disconnected: false } });
  });

  it('never reaches a connection to an app that isn’t the company’s', async () => {
    const { own, admin, app } = await companyApp();
    const { app: staffApp, secret } = await registerApp();
    await connected(own.id, staffApp, secret);
    const row = await db.query.oauthGrant.findFirst();
    const connection = row?.id ?? '';

    for (const through of [app.id, staffApp.id]) {
      // eslint-disable-next-line no-await-in-loop -- One app after another.
      await expect(
        disconnectFromApp(ctx, admin, { company: own.id, app: through, connection }),
      ).rejects.toMatchObject({ code: 'not_found' });
    }
    await expect(
      listAppConnections(ctx, admin, { company: own.id, app: staffApp.id }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('whom an app of the staff’s is for', () => {
  it('is everyone unless chosen, and refuses anything else', async () => {
    const { app, admin } = await registerApp();
    expect(app).toMatchObject({ audience: 'everyone', companyId: null });

    const { app: forStaff } = await registerApp('public', { audience: 'staff' });

    expect(forStaff.audience).toBe('staff');
    await expect(addApp(ctx, admin, { ...FIELDS, audience: 'company' })).rejects.toThrow();
    await expect(editApp(ctx, admin, app.id, { ...FIELDS, audience: 'company' })).rejects.toThrow();
  });

  it('ends the connections of people who aren’t staff once it’s staff only', async () => {
    const { app, admin } = await registerApp();
    const client = await freshClient();
    const support = await actorFor(db, (await staffActor(db, 'support')).id, {});
    await allow(client, app, pkce());
    await allow(support, app, pkce());

    const kept = await editApp(ctx, admin, app.id, FIELDS);
    expect(kept).toMatchObject({ app: { audience: 'everyone' }, disconnected: 0 });
    const narrowed = await editApp(ctx, admin, app.id, { ...FIELDS, audience: 'staff' });

    expect(narrowed).toMatchObject({ app: { audience: 'staff', connections: 1 }, disconnected: 1 });
    expect(await auditEvents(db, { action: 'oauth_grant_revoked' })).toEqual([
      expect.objectContaining({
        targetUserId: client.id,
        details: expect.objectContaining({ reason: 'audience_narrowed' }),
      }),
    ]);
    // Left out, whom it's for stays as it is.
    expect((await editApp(ctx, admin, app.id, FIELDS)).app.audience).toBe('staff');
    // A form from before that change doesn't let everyone in again.
    await expect(
      editApp(ctx, admin, app.id, { ...FIELDS, audience: 'everyone', audienceFrom: 'everyone' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect((await getApp(ctx, admin, app.id)).audience).toBe('staff');
    const opened = { ...FIELDS, audience: 'everyone', audienceFrom: 'staff' };
    expect((await editApp(ctx, admin, app.id, opened)).app.audience).toBe('everyone');
  });
});
