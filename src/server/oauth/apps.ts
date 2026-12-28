/**
 * @file The apps registered for OAuth (decision 0086): their name, kind,
 * what they may ask for and where they may send people back. Staff Admins
 * register the staff's own, for everyone or only the staff, and a company's
 * Admins their company's, which only its people can use (decision 0106); each
 * service takes the company, or `null` for the staff's, and finds no other's.
 * A confidential app gets a client secret, shown once and renewable; a
 * public one has none. Narrowing what an app may ask for, or whom it's for,
 * ends the connections that no longer fit; removing an app ends every
 * connection, and keeps its row. Every change needs `staff:manage` or
 * `company:apps`, checked again in its transaction, is refused while signed
 * in as someone and is audited.
 */
import { and, asc, count, eq, isNull, not, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { DatabaseTransaction } from '@/db';
import { company, oauthApp, oauthGrant, user } from '@/db/schema';
import { API_SCOPES, type ApiScope } from '@/lib/api-tokens';
import { needsRecentConfirmation } from '@/lib/authz/mfa';
import type { Permission } from '@/lib/authz/permissions';
import { firstRow } from '@/lib/defined';
import {
  type AppAudience,
  MAX_COMPANY_OAUTH_APPS,
  MAX_OAUTH_APP_NAME_LENGTH,
  MAX_OAUTH_APPS,
  MAX_REDIRECT_URIS,
  OAUTH_APP_KINDS,
  OAUTH_SECRET_START_LENGTH,
  type OAuthAppKind,
  redirectUriProblem,
  STAFF_APP_AUDIENCES,
} from '@/lib/oauth';

import type { Actor } from '../actor';
import { readApiEnabled } from '../api';
import { recordEvent } from '../audit';
import connectionLive from '../connection-live';
import type { ServiceContext } from '../context';
import { companyDeactivatedError, notFoundError, parseId, ServiceError } from '../errors';
import { endConnections, neverExchanged } from './connections';
import { type AppOwner, assertStillManagesApps, ownedBy, ownerToManage } from './owner';
import { hashOAuthSecret, newClientSecret } from './secrets';

/** An app as those who manage it see it: never its secret. */
export interface AppView extends AppAudience {
  /** Its ID, which is its client ID. */
  id: string;
  /** Its name. */
  name: string;
  /** Whether it keeps a secret. */
  kind: OAuthAppKind;
  /** What it may ask for. */
  scopes: ApiScope[];
  /** Where it may send people back. */
  redirectUris: string[];
  /** Its secret's first characters, or `null` for a public app. */
  secretStart: string | null;
  /** When it was added. */
  createdAt: Date;
  /** How many people have a live connection to it. */
  connections: number;
}

/** What an app is added with. */
export interface NewApp {
  /** Its name. */
  name: string;
  /** Its kind, as a form sends it. */
  kind: string;
  /** What it may ask for. */
  scopes: readonly string[];
  /** Its redirect addresses, as typed. */
  redirectUris: readonly string[];
  /**
   * Who an app of the staff's is for (`STAFF_APP_AUDIENCES`), as a form sends it. Left out, a new
   * app is for everyone and a changed one keeps whom it's for. A company's app is always its
   * company's, whatever is sent.
   */
  audience?: string;
}

/** What an app's edit changes: everything but its kind. */
export interface AppChanges extends Omit<NewApp, 'kind'> {
  /**
   * Whom the app was for when the form opened: an edit that chooses whom it's for is refused
   * when that changed meanwhile. Left out, it isn't checked.
   */
  audienceFrom?: string;
}

/** An app's name: one line of text. */
const nameSchema = z
  .string()
  .trim()
  .min(1, { error: 'errors.oauth.name' })
  .max(MAX_OAUTH_APP_NAME_LENGTH, { error: 'errors.oauth.name' })
  // eslint-disable-next-line no-control-regex -- A name is one line of text: no control characters.
  .refine((name) => !/[\u0000-\u001f\u007f]/.test(name), { error: 'errors.oauth.name' });

/** What an app may ask for, in the list's order. */
const scopesSchema = z
  .array(z.enum(API_SCOPES, { error: 'errors.oauth.scopes' }))
  .min(1, { error: 'errors.oauth.scopes' })
  .transform((scopes) => API_SCOPES.filter((scope) => scopes.includes(scope)));

/** Who an app of the staff's may be for. */
const audienceSchema = z.enum(STAFF_APP_AUDIENCES, { error: 'errors.oauth.audience' });

/**
 * Checks an app's redirect addresses: trimmed, without empty lines or
 * repeats, one to {@link MAX_REDIRECT_URIS}, each one it may register.
 *
 * @param values - The addresses, as typed.
 * @param kind - The app's kind.
 * @returns The addresses to keep.
 * @throws {ServiceError} `invalid` (`errors.oauth.redirectUris`, `errors.oauth.redirectUri`).
 */
function checkRedirectUris(values: readonly string[], kind: OAuthAppKind): string[] {
  const uris = [...new Set(values.map((value) => value.trim()).filter((value) => value !== ''))];
  if (uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
    throw new ServiceError('invalid', 'errors.oauth.redirectUris', { max: MAX_REDIRECT_URIS });
  }
  for (const uri of uris) {
    const problem = redirectUriProblem(uri, kind);
    if (problem) {
      throw new ServiceError('invalid', 'errors.oauth.redirectUri', {
        problem,
        address: uri.slice(0, 200),
      });
    }
  }
  return uris;
}

/** The columns of {@link AppView}, but the count. */
const VIEW_COLUMNS = {
  id: oauthApp.id,
  name: oauthApp.name,
  kind: oauthApp.kind,
  audience: oauthApp.audience,
  companyId: oauthApp.companyId,
  scopes: oauthApp.scopes,
  redirectUris: oauthApp.redirectUris,
  secretStart: oauthApp.secretStart,
  createdAt: oauthApp.createdAt,
};

/**
 * How many live connections an app has, as the list of them counts: one whose
 * code was never exchanged gave out nothing. The app's ID is named with its table:
 * in a query on one table, drizzle writes a column without it, and a bare
 * `"id"` inside the subquery would be the connection's own.
 */
const CONNECTION_COUNT = sql<number>`(
  select count(*)::int from ${oauthGrant}
  where ${oauthGrant.appId} = ${sql.identifier('oauth_app')}.${sql.identifier('id')}
    and ${connectionLive()}
    and not ${neverExchanged()}
)`;

/**
 * Checks that the actor confirmed it's them with their second step in the
 * last 15 minutes, for a change that decides where people's access goes (an
 * app's redirect addresses, its secret), as for webhooks.
 *
 * @param actor - The acting user.
 * @throws {ServiceError} `confirmation_required` otherwise.
 */
function assertConfirmed(actor: Actor): void {
  if (needsRecentConfirmation(actor)) {
    throw new ServiceError('confirmation_required', 'errors.oauth.appConfirmationRequired');
  }
}

/**
 * Refuses one more app than an owner may have. A company's row is locked
 * first ("Lock order" in `docs/security-measures.md`, step 1), so its apps
 * are added one at a time and never pass the limit, and none is added to a
 * company while it's being deactivated.
 *
 * @param tx - The addition's transaction.
 * @param actor - The acting user, whose right is checked again.
 * @param owner - Whose app it is.
 * @throws {ServiceError} `forbidden`; `not_found`; `invalid` past {@link MAX_OAUTH_APPS} or
 *   {@link MAX_COMPANY_OAUTH_APPS}, and for a deactivated company.
 */
async function assertRoomForApp(
  tx: DatabaseTransaction,
  actor: Actor,
  owner: AppOwner,
): Promise<void> {
  if (owner.companyId !== null) {
    const [found] = await tx
      .select({
        deactivatedAt: company.deactivatedAt,
        deletionStartedAt: company.deletionStartedAt,
      })
      .from(company)
      .where(eq(company.id, owner.companyId))
      .for('no key update');
    if (!found || found.deletionStartedAt !== null) {
      throw notFoundError();
    }
    if (found.deactivatedAt !== null) {
      throw companyDeactivatedError();
    }
  }
  await assertStillManagesApps(tx, actor, owner);
  const [{ registered } = { registered: 0 }] = await tx
    .select({ registered: count() })
    .from(oauthApp)
    .where(and(ownedBy(owner), isNull(oauthApp.removedAt)));
  if (owner.companyId === null) {
    if (registered >= MAX_OAUTH_APPS) {
      throw new ServiceError('invalid', 'errors.oauth.tooManyApps', { count: MAX_OAUTH_APPS });
    }
  } else if (registered >= MAX_COMPANY_OAUTH_APPS) {
    throw new ServiceError('invalid', 'errors.oauth.tooManyCompanyApps', {
      count: MAX_COMPANY_OAUTH_APPS,
    });
  }
}

/**
 * Whether a company's Apps tab shows to a reader (decision 0106): while the
 * API is on, to those who manage the company's apps. It's tidiness: the
 * services check the right themselves.
 *
 * @param ctx - Service context.
 * @param access - The reader's access to the company.
 * @param access.permissions - Their permissions there.
 * @returns Whether it shows.
 */
export async function showsCompanyApps(
  ctx: ServiceContext,
  access: { permissions: ReadonlySet<Permission> },
): Promise<boolean> {
  return access.permissions.has('company:apps') && readApiEnabled(ctx.db);
}

/**
 * Lists the staff's own apps or a company's, oldest first.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, or `company:apps` in the company.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @returns The apps.
 * @throws {ServiceError} `forbidden`; `not_found` for a company the actor can't see.
 */
export async function listApps(
  ctx: ServiceContext,
  actor: Actor,
  companyRef: string | null = null,
): Promise<AppView[]> {
  const owner = await ownerToManage(ctx, actor, companyRef, false);
  return ctx.db
    .select({ ...VIEW_COLUMNS, connections: CONNECTION_COUNT })
    .from(oauthApp)
    .where(and(ownedBy(owner), isNull(oauthApp.removedAt)))
    .orderBy(asc(oauthApp.createdAt), asc(oauthApp.id));
}

/**
 * Reads a registered app.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, or `company:apps` in the company.
 * @param appId - Its ID.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @returns The app.
 * @throws {ServiceError} `forbidden`; `not_found` for one that doesn't exist, was removed or is
 *   someone else's.
 */
export async function getApp(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
  companyRef: string | null = null,
): Promise<AppView> {
  const owner = await ownerToManage(ctx, actor, companyRef, false);
  const [found] = await ctx.db
    .select({ ...VIEW_COLUMNS, connections: CONNECTION_COUNT })
    .from(oauthApp)
    .where(and(eq(oauthApp.id, parseId(appId)), ownedBy(owner), isNull(oauthApp.removedAt)));
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Registers an app. A confidential one gets a client secret, shown this once.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, or `company:apps` in the company.
 * @param input - Its fields.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @returns The app, and its secret (`null` for a public one).
 * @throws {ZodError} For a name, kind, scopes or audience it refuses.
 * @throws {ServiceError} `forbidden`; `not_found`; `signed_in_as`; `confirmation_required`;
 *   `invalid` for redirect addresses it refuses, past {@link MAX_OAUTH_APPS} (a company's
 *   {@link MAX_COMPANY_OAUTH_APPS}) and in a deactivated company.
 */
export async function addApp(
  ctx: ServiceContext,
  actor: Actor,
  input: NewApp,
  companyRef: string | null = null,
): Promise<{ app: AppView; secret: string | null }> {
  const owner = await ownerToManage(ctx, actor, companyRef, true);
  assertConfirmed(actor);
  const name = nameSchema.parse(input.name);
  const kind = z.enum(OAUTH_APP_KINDS, { error: 'errors.oauth.kind' }).parse(input.kind);
  const scopes = scopesSchema.parse(input.scopes);
  const redirectUris = checkRedirectUris(input.redirectUris, kind);
  const audience =
    owner.companyId === null ? audienceSchema.parse(input.audience ?? 'everyone') : 'company';
  const secret = kind === 'confidential' ? newClientSecret() : null;
  const app = await ctx.db.transaction(async (tx) => {
    await assertRoomForApp(tx, actor, owner);
    const added = firstRow(
      await tx
        .insert(oauthApp)
        .values({
          name,
          kind,
          audience,
          companyId: owner.companyId,
          scopes,
          redirectUris,
          secretHash: secret === null ? null : hashOAuthSecret(secret),
          secretStart: secret === null ? null : secret.slice(0, OAUTH_SECRET_START_LENGTH),
          createdBy: actor.id,
        })
        .returning(VIEW_COLUMNS),
      'the added app',
    );
    await recordEvent(
      ctx,
      {
        action: 'oauth_app_added',
        actorUserId: actor.id,
        companyId: owner.companyId,
        details: { app: added.id, name, kind, audience, scopes, redirectUris },
      },
      tx,
    );
    return { ...added, connections: 0 };
  });
  return { app, secret };
}

/**
 * Changes an app's name, what it may ask for, its redirect addresses and, for
 * an app of the staff's, whom it's for. Connections that hold a scope it may
 * no longer ask for end, and those of people it's no longer for.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, or `company:apps` in the company.
 * @param appId - Its ID.
 * @param input - Its new fields.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @returns The app, and how many connections ended.
 * @throws {ZodError} For a name, scopes or audience it refuses.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `confirmation_required`; `not_found`;
 *   `invalid` for redirect addresses it refuses; `conflict` when whom it's for changed meanwhile.
 */
export async function editApp(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
  input: AppChanges,
  companyRef: string | null = null,
): Promise<{ app: AppView; disconnected: number }> {
  const owner = await ownerToManage(ctx, actor, companyRef, true);
  assertConfirmed(actor);
  const id = parseId(appId);
  const name = nameSchema.parse(input.name);
  const scopes = scopesSchema.parse(input.scopes);
  const chosen =
    owner.companyId === null && input.audience !== undefined
      ? audienceSchema.parse(input.audience)
      : null;
  return ctx.db.transaction(async (tx) => {
    await assertStillManagesApps(tx, actor, owner);
    const [found] = await tx
      .select({ kind: oauthApp.kind, audience: oauthApp.audience })
      .from(oauthApp)
      .where(and(eq(oauthApp.id, id), ownedBy(owner), isNull(oauthApp.removedAt)))
      .for('update');
    if (!found) {
      throw notFoundError();
    }
    // A page from before a colleague's change would undo it, letting everyone in again.
    if (
      chosen !== null &&
      input.audienceFrom !== undefined &&
      input.audienceFrom !== found.audience
    ) {
      throw new ServiceError('conflict', 'errors.oauth.audienceChanged');
    }
    const redirectUris = checkRedirectUris(input.redirectUris, found.kind);
    const audience = chosen ?? found.audience;
    const changed = firstRow(
      await tx
        .update(oauthApp)
        .set({ name, scopes, redirectUris, audience })
        .where(eq(oauthApp.id, id))
        .returning(VIEW_COLUMNS),
      'the changed app',
    );
    // Connections holding a scope the app may no longer ask for end: their tokens would do more.
    const wider = await tx
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(
        and(
          eq(oauthGrant.appId, id),
          connectionLive(),
          sql`not (${oauthGrant.scopes} <@ ${sql.param(scopes)}::text[])`,
        ),
      );
    const ended = await endConnections(
      ctx,
      tx,
      wider.map((row) => row.id),
      'scopes_narrowed',
      actor.id,
    );
    // So do those of people who aren't on the staff, once it's for the staff alone.
    const outside =
      audience === 'staff'
        ? await tx
            .select({ id: oauthGrant.id })
            .from(oauthGrant)
            .innerJoin(user, eq(user.id, oauthGrant.userId))
            .where(and(eq(oauthGrant.appId, id), isNull(user.platformRole), connectionLive()))
        : [];
    const endedOutside = await endConnections(
      ctx,
      tx,
      outside.map((row) => row.id),
      'audience_narrowed',
      actor.id,
    );
    await recordEvent(
      ctx,
      {
        action: 'oauth_app_changed',
        actorUserId: actor.id,
        companyId: owner.companyId,
        details: { app: id, name, audience, scopes, redirectUris },
      },
      tx,
    );
    const [{ live } = { live: 0 }] = await tx
      .select({ live: count() })
      .from(oauthGrant)
      .where(and(eq(oauthGrant.appId, id), connectionLive(), not(neverExchanged())));
    return {
      app: { ...changed, connections: live },
      disconnected: ended.length + endedOutside.length,
    };
  });
}

/**
 * Gives a confidential app a new client secret; the old one stops working at
 * once.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, or `company:apps` in the company.
 * @param appId - Its ID.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @returns The new secret, shown this once.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `confirmation_required`; `not_found`, also
 *   for a public app.
 */
export async function renewAppSecret(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
  companyRef: string | null = null,
): Promise<{ secret: string }> {
  const owner = await ownerToManage(ctx, actor, companyRef, true);
  assertConfirmed(actor);
  const id = parseId(appId);
  const secret = newClientSecret();
  await ctx.db.transaction(async (tx) => {
    await assertStillManagesApps(tx, actor, owner);
    const renewed = await tx
      .update(oauthApp)
      .set({
        secretHash: hashOAuthSecret(secret),
        secretStart: secret.slice(0, OAUTH_SECRET_START_LENGTH),
      })
      .where(
        and(
          eq(oauthApp.id, id),
          ownedBy(owner),
          isNull(oauthApp.removedAt),
          eq(oauthApp.kind, 'confidential'),
        ),
      )
      .returning({ name: oauthApp.name });
    const [app] = renewed;
    if (!app) {
      throw notFoundError();
    }
    await recordEvent(
      ctx,
      {
        action: 'oauth_app_secret_renewed',
        actorUserId: actor.id,
        companyId: owner.companyId,
        details: { app: id, name: app.name },
      },
      tx,
    );
  });
  return { secret };
}

/**
 * Removes an app: every connection to it ends, and it can't connect again.
 * Its row is kept, so the audit log and the ended connections can name it.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`, or `company:apps` in the company.
 * @param appId - Its ID.
 * @param companyRef - The company's ID or URL name, or `null` for the staff's own apps.
 * @returns How many connections ended.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `not_found` for one that doesn't exist or
 *   was removed.
 */
export async function removeApp(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
  companyRef: string | null = null,
): Promise<{ disconnected: number }> {
  const owner = await ownerToManage(ctx, actor, companyRef, true);
  const id = parseId(appId);
  return ctx.db.transaction(async (tx) => {
    await assertStillManagesApps(tx, actor, owner);
    const removed = await tx
      .update(oauthApp)
      .set({ removedAt: sql`now()`, removedBy: actor.id })
      .where(and(eq(oauthApp.id, id), ownedBy(owner), isNull(oauthApp.removedAt)))
      .returning({ name: oauthApp.name });
    const [app] = removed;
    if (!app) {
      throw notFoundError();
    }
    const live = await tx
      .select({ id: oauthGrant.id })
      .from(oauthGrant)
      .where(and(eq(oauthGrant.appId, id), connectionLive()));
    const ended = await endConnections(
      ctx,
      tx,
      live.map((row) => row.id),
      'app_removed',
      actor.id,
    );
    await recordEvent(
      ctx,
      {
        action: 'oauth_app_removed',
        actorUserId: actor.id,
        companyId: owner.companyId,
        details: { app: id, name: app.name, disconnected: ended.length },
      },
      tx,
    );
    return { disconnected: ended.length };
  });
}
