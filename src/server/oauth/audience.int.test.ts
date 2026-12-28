/**
 * @file Integration tests for whom an app is for (decision 0106): a
 * company's app is allowed by, and acts as, only people at that company,
 * and only as someone there; a staff-only app only for the staff. Losing
 * the role ends the connection, also when it's lost while the app is being
 * allowed, and a deactivated company's apps wait for it to come back.
 */
import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import { company, membership, oauthApp, oauthGrant, user } from '@/db/schema';

import {
  actorFor,
  addMember,
  atTheSameMoment,
  auditEvents,
  createCompany,
  memberActor,
  saveSettings,
  staffActor,
} from '../../../tests/integration/helpers';
import { assertStillManages } from '../access';
import type { Actor } from '../actor';
import { callerOf } from '../api';
import { recordEvent } from '../audit';
import { changeMemberRole, removeMember } from '../people/members';
import { removeFromStaff } from '../people/staff';
import { approveApp, checkAuthorizeRequest, denyApp } from './authorize';
import {
  allow,
  authorizeParams,
  callToken,
  ctx,
  db,
  exchange,
  freshClient,
  keepAppTo,
  pkce,
  registerApp,
  tokensOf,
} from './test-helpers';

beforeEach(async () => {
  await saveSettings(db, { 'api.enabled': true });
});

/**
 * The same person, just signed in, so they may allow an app.
 *
 * @param actor - The person.
 * @returns Them, with a fresh session.
 */
function fresh(actor: Actor): Promise<Actor> {
  return actorFor(db, actor.id, {});
}

/**
 * A company with an app of its own.
 *
 * @returns The company, the app and its secret.
 */
async function companyWithApp() {
  const own = await createCompany(db, { name: 'Adiutor Tests' });
  const { app, secret } = await registerApp();
  await keepAppTo(app, own.id);
  return { own, app, secret };
}

/**
 * Allows an app as someone and gets its first tokens.
 *
 * @param app - The app.
 * @param app.id - Its ID.
 * @param secret - Its secret.
 * @param person - The person.
 * @returns The tokens.
 */
async function connect(app: { id: string }, secret: string | null, person: Actor) {
  const pair = pkce();
  const { code } = await allow(person, app, pair, { scope: 'read write' });
  const answer = await exchange(app, secret, code, pair);
  expect(answer.status).toBe(200);
  return tokensOf(answer);
}

/**
 * Whom a call with an access token acts as.
 *
 * @param access - The token.
 * @returns The actor, or `null` when it doesn't count.
 */
async function actsAs(access: string): Promise<Actor | null> {
  return (await callerOf(ctx, `Bearer ${access}`))?.actor ?? null;
}

/**
 * Why someone's connections ended, by the audit log.
 *
 * @param userId - The person.
 * @returns The reasons.
 */
async function endReasons(userId: string): Promise<unknown[]> {
  const events = await auditEvents(db, { action: 'oauth_grant_revoked', targetUserId: userId });
  return events.map(({ details }) => (details as { reason?: unknown } | null)?.reason);
}

describe('allowing an app', () => {
  it('asks people at the company, whatever their role, and names the company', async () => {
    const { own, app } = await companyWithApp();

    for (const role of ['admin', 'client', 'watcher'] as const) {
      // eslint-disable-next-line no-await-in-loop -- One role after another keeps the failure readable.
      const person = await memberActor(db, own.id, role);
      // eslint-disable-next-line no-await-in-loop -- As above.
      const check = await checkAuthorizeRequest(ctx, person, authorizeParams(app, pkce()));
      expect(check).toMatchObject({
        kind: 'ask',
        request: { app: { id: app.id, company: { id: own.id, name: 'Adiutor Tests' } } },
      });
    }
  });

  it('answers everyone else as for an unknown app, before looking at anything else', async () => {
    const { app } = await companyWithApp();
    const outsiders = [
      await freshClient(),
      await fresh(await staffActor(db, 'support')),
      await fresh(await staffActor(db, 'platform_admin')),
    ];
    const params = authorizeParams(app, pkce());

    for (const person of outsiders) {
      // eslint-disable-next-line no-await-in-loop -- One person after another.
      expect(await checkAuthorizeRequest(ctx, person, params)).toEqual({
        kind: 'refused',
        reason: 'app',
      });
      expect(
        // eslint-disable-next-line no-await-in-loop -- As above.
        await checkAuthorizeRequest(ctx, person, {
          ...params,
          redirectUri: 'https://adiutor.test/elsewhere',
        }),
      ).toEqual({ kind: 'refused', reason: 'app' });
      // eslint-disable-next-line no-await-in-loop -- As above.
      await expect(denyApp(ctx, person, params)).rejects.toMatchObject({ code: 'invalid' });
    }
    const [client] = outsiders;
    await expect(approveApp(ctx, client as Actor, params, '90')).rejects.toMatchObject({
      code: 'invalid',
    });
    expect(await db.$count(oauthGrant)).toBe(0);
  });

  it('keeps a staff-only app to the staff', async () => {
    const { app } = await registerApp();
    await keepAppTo(app, null);
    const support = await fresh(await staffActor(db, 'support'));

    expect((await checkAuthorizeRequest(ctx, support, authorizeParams(app, pkce()))).kind).toBe(
      'ask',
    );
    expect(
      await checkAuthorizeRequest(ctx, await freshClient(), authorizeParams(app, pkce())),
    ).toEqual({ kind: 'refused', reason: 'app' });
  });

  it('makes no connection for someone removed from the company at the same moment', async () => {
    const { own, app } = await companyWithApp();
    const person = await fresh(await memberActor(db, own.id, 'client'));

    const { second } = await atTheSameMoment(
      db,
      async (tx) => {
        await tx.select({ id: user.id }).from(user).where(eq(user.id, person.id)).for('share');
        await tx
          .delete(membership)
          .where(and(eq(membership.userId, person.id), eq(membership.companyId, own.id)));
      },
      () => approveApp(ctx, person, authorizeParams(app, pkce()), '90'),
    );

    expect(second).toMatchObject({ status: 'rejected', reason: { code: 'invalid' } });
    expect(await db.$count(oauthGrant)).toBe(0);
  });
});

describe('allowing an app while it’s changed', () => {
  it('waits for the change without holding up what it records about the person', async () => {
    const { app } = await registerApp();
    const person = await freshClient();

    const { second } = await atTheSameMoment(
      db,
      (tx) =>
        tx.select({ id: oauthApp.id }).from(oauthApp).where(eq(oauthApp.id, app.id)).for('update'),
      () => approveApp(ctx, person, authorizeParams(app, pkce()), '90'),
      // As a change does that ends the person's earlier connection: it points at their account.
      async (tx) => {
        await recordEvent(ctx, { action: 'oauth_grant_revoked', targetUserId: person.id }, tx);
      },
    );

    expect(second.status).toBe('fulfilled');
  });
});

describe('whom a company’s app acts as', () => {
  it('is the person at that company alone, without their other company or staff role', async () => {
    const { own, app, secret } = await companyWithApp();
    const other = await createCompany(db);
    const person = await staffActor(db, 'support');
    await addMember(db, own.id, person.id, 'client');
    await addMember(db, other.id, person.id, 'client');

    const { access } = await connect(app, secret, await fresh(person));

    expect(await actsAs(access)).toMatchObject({
      id: person.id,
      platformRole: null,
      memberships: { [own.id]: 'client' },
      onlyCompany: own.id,
    });
  });

  it('follows their role at the company', async () => {
    const { own, app, secret } = await companyWithApp();
    const admin = await fresh(await staffActor(db, 'manager'));
    const person = await fresh(await memberActor(db, own.id, 'client'));
    const { access } = await connect(app, secret, person);
    const [row] = await db
      .select({ id: membership.id })
      .from(membership)
      .where(eq(membership.userId, person.id));

    await changeMemberRole(ctx, admin, {
      companyId: own.id,
      membershipId: row?.id ?? '',
      role: 'watcher',
    });

    expect((await actsAs(access))?.memberships).toEqual({ [own.id]: 'watcher' });
  });

  it('keeps to the company where a change reads their rights again', async () => {
    const own = await createCompany(db);
    const other = await createCompany(db);
    const person = await staffActor(db, 'support');
    const asApp = { id: person.id, onlyCompany: own.id };
    /**
     * Checks a right in a transaction of its own.
     *
     * @param companyId - Where.
     * @returns What was found.
     */
    const check = (companyId: string | null) =>
      db.transaction((tx) => assertStillManages(tx, asApp, companyId, 'requests:view'));

    // On the staff, but no longer at the company.
    await expect(check(own.id)).rejects.toMatchObject({ code: 'forbidden' });
    await addMember(db, own.id, person.id, 'client');
    await addMember(db, other.id, person.id, 'client');
    expect((await check(own.id)).users.get(person.id)?.platformRole).toBeNull();
    await expect(check(other.id)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(check(null)).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('losing the role an app is for', () => {
  it('ends the connections to the company’s apps, and no other, on leaving it', async () => {
    const { own, app, secret } = await companyWithApp();
    const { app: open, secret: openSecret } = await registerApp();
    const manager = await staffActor(db, 'manager');
    const person = await fresh(await memberActor(db, own.id, 'client'));
    const inCompany = await connect(app, secret, person);
    const everywhere = await connect(open, openSecret, person);
    const [row] = await db
      .select({ id: membership.id })
      .from(membership)
      .where(eq(membership.userId, person.id));

    await removeMember(ctx, manager, { companyId: own.id, membershipId: row?.id ?? '' });

    expect(await actsAs(inCompany.access)).toBeNull();
    expect((await actsAs(everywhere.access))?.id).toBe(person.id);
    expect(await endReasons(person.id)).toEqual(['left_company']);
    // Coming back doesn't bring the connection back.
    await addMember(db, own.id, person.id, 'client');
    expect(await actsAs(inCompany.access)).toBeNull();
  });

  it('ends the connections to staff-only apps on leaving the staff', async () => {
    const { app, secret } = await registerApp();
    await keepAppTo(app, null);
    const admin = await staffActor(db, 'platform_admin');
    const support = await fresh(await staffActor(db, 'support'));
    const { access } = await connect(app, secret, support);
    expect((await actsAs(access))?.platformRole).toBe('support');

    await removeFromStaff(ctx, admin, support.id);

    expect(await actsAs(access)).toBeNull();
    expect(await endReasons(support.id)).toEqual(['no_longer_staff']);
  });

  it('refuses a call and a refresh by itself, before anything ends the connection', async () => {
    const { own, app, secret } = await companyWithApp();
    const person = await fresh(await memberActor(db, own.id, 'client'));
    const { access, refresh } = await connect(app, secret, person);

    await db.delete(membership).where(eq(membership.userId, person.id));

    expect(await actsAs(access)).toBeNull();
    expect(
      await callToken(app, secret, { grant_type: 'refresh_token', refresh_token: refresh }),
    ).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });
  });
});

describe('a company that’s deactivated or deleted', () => {
  it('pauses its apps, which go on with the same tokens once it’s back', async () => {
    const { own, app, secret } = await companyWithApp();
    const person = await fresh(await memberActor(db, own.id, 'client'));
    const { access, refresh } = await connect(app, secret, person);
    const renewal = { grant_type: 'refresh_token', refresh_token: refresh };

    await db.update(company).set({ deactivatedAt: new Date() }).where(eq(company.id, own.id));

    expect(await actsAs(access)).toBeNull();
    expect(await callToken(app, secret, renewal)).toMatchObject({
      status: 503,
      body: { error: 'temporarily_unavailable' },
    });
    expect(await checkAuthorizeRequest(ctx, person, authorizeParams(app, pkce()))).toEqual({
      kind: 'refused',
      reason: 'app',
    });

    await db.update(company).set({ deactivatedAt: null }).where(eq(company.id, own.id));

    expect((await actsAs(access))?.id).toBe(person.id);
    expect((await callToken(app, secret, renewal)).status).toBe(200);
  });

  it('takes its apps and their connections with it', async () => {
    const { own, app, secret } = await companyWithApp();
    const person = await fresh(await memberActor(db, own.id, 'client'));
    const { access } = await connect(app, secret, person);

    await db.update(company).set({ deletionStartedAt: new Date() }).where(eq(company.id, own.id));
    expect(await actsAs(access)).toBeNull();
    await db.delete(company).where(eq(company.id, own.id));

    expect(await db.$count(oauthApp, eq(oauthApp.id, app.id))).toBe(0);
    expect(await db.$count(oauthGrant, eq(oauthGrant.userId, person.id))).toBe(0);
  });
});
