/**
 * @file The apps staff Admins register for OAuth (decision 0086): their
 * name, kind, what they may ask for and where they may send people back.
 * A confidential app gets a client secret, shown once and renewable; a
 * public one has none. Narrowing what an app may ask for ends the
 * connections that hold a scope it lost; removing an app ends every
 * connection, and keeps its row. Every change needs `staff:manage`, is
 * refused while signed in as someone and is audited.
 */
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { oauthApp, oauthGrant } from '@/db/schema';
import { API_SCOPES, type ApiScope } from '@/lib/api-tokens';
import { needsRecentConfirmation } from '@/lib/authz/mfa';
import { firstRow } from '@/lib/defined';
import {
  MAX_OAUTH_APP_NAME_LENGTH,
  MAX_OAUTH_APPS,
  MAX_REDIRECT_URIS,
  OAUTH_APP_KINDS,
  OAUTH_SECRET_START_LENGTH,
  type OAuthAppKind,
  redirectUriProblem,
} from '@/lib/oauth';

import { assertNotSignedInAs, assertPermission, getGlobalPermissions } from '../access';
import type { Actor } from '../actor';
import { recordEvent } from '../audit';
import connectionLive from '../connection-live';
import type { ServiceContext } from '../context';
import { notFoundError, parseId, ServiceError } from '../errors';
import { endConnections } from './connections';
import { hashOAuthSecret, newClientSecret } from './secrets';

/** An app as staff Admins see it: never its secret. */
export interface AppView {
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
}

/** What an app's edit changes: everything but its kind. */
export type AppChanges = Omit<NewApp, 'kind'>;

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
  scopes: oauthApp.scopes,
  redirectUris: oauthApp.redirectUris,
  secretStart: oauthApp.secretStart,
  createdAt: oauthApp.createdAt,
};

/**
 * How many live connections an app has. The app's ID is named with its table:
 * in a query on one table, drizzle writes a column without it, and a bare
 * `"id"` inside the subquery would be the connection's own.
 */
const CONNECTION_COUNT = sql<number>`(
  select count(*)::int from ${oauthGrant}
  where ${oauthGrant.appId} = ${sql.identifier('oauth_app')}.${sql.identifier('id')}
    and ${connectionLive()}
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
 * Checks that the actor may manage apps.
 *
 * @param actor - The acting user.
 * @param change - Whether it's a change, refused while signed in as someone.
 * @throws {ServiceError} `forbidden`; `signed_in_as` for a change.
 */
function assertManages(actor: Actor, change: boolean): void {
  if (change) {
    assertNotSignedInAs(actor);
  }
  assertPermission(getGlobalPermissions(actor), 'staff:manage');
}

/**
 * Lists the registered apps, oldest first.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @returns The apps.
 * @throws {ServiceError} `forbidden`.
 */
export async function listApps(ctx: ServiceContext, actor: Actor): Promise<AppView[]> {
  assertManages(actor, false);
  return ctx.db
    .select({ ...VIEW_COLUMNS, connections: CONNECTION_COUNT })
    .from(oauthApp)
    .where(isNull(oauthApp.removedAt))
    .orderBy(asc(oauthApp.createdAt), asc(oauthApp.id));
}

/**
 * Reads a registered app.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param appId - Its ID.
 * @returns The app.
 * @throws {ServiceError} `forbidden`; `not_found` for one that doesn't exist or was removed.
 */
export async function getApp(ctx: ServiceContext, actor: Actor, appId: string): Promise<AppView> {
  assertManages(actor, false);
  const [found] = await ctx.db
    .select({ ...VIEW_COLUMNS, connections: CONNECTION_COUNT })
    .from(oauthApp)
    .where(and(eq(oauthApp.id, parseId(appId)), isNull(oauthApp.removedAt)));
  if (!found) {
    throw notFoundError();
  }
  return found;
}

/**
 * Registers an app. A confidential one gets a client secret, shown this once.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param input - Its fields.
 * @returns The app, and its secret (`null` for a public one).
 * @throws {ZodError} For a name, kind or scopes it refuses.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `confirmation_required`; `invalid` for
 *   redirect addresses it refuses and past {@link MAX_OAUTH_APPS}.
 */
export async function addApp(
  ctx: ServiceContext,
  actor: Actor,
  input: NewApp,
): Promise<{ app: AppView; secret: string | null }> {
  assertManages(actor, true);
  assertConfirmed(actor);
  const name = nameSchema.parse(input.name);
  const kind = z.enum(OAUTH_APP_KINDS, { error: 'errors.oauth.kind' }).parse(input.kind);
  const scopes = scopesSchema.parse(input.scopes);
  const redirectUris = checkRedirectUris(input.redirectUris, kind);
  const secret = kind === 'confidential' ? newClientSecret() : null;
  const app = await ctx.db.transaction(async (tx) => {
    const [{ registered } = { registered: 0 }] = await tx
      .select({ registered: count() })
      .from(oauthApp)
      .where(isNull(oauthApp.removedAt));
    if (registered >= MAX_OAUTH_APPS) {
      throw new ServiceError('invalid', 'errors.oauth.tooManyApps', { count: MAX_OAUTH_APPS });
    }
    const added = firstRow(
      await tx
        .insert(oauthApp)
        .values({
          name,
          kind,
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
        details: { app: added.id, name, kind, scopes, redirectUris },
      },
      tx,
    );
    return { ...added, connections: 0 };
  });
  return { app, secret };
}

/**
 * Changes an app's name, what it may ask for and its redirect addresses.
 * Connections that hold a scope it may no longer ask for end.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param appId - Its ID.
 * @param input - Its new fields.
 * @returns The app, and how many connections ended.
 * @throws {ZodError} For a name or scopes it refuses.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `confirmation_required`; `not_found`;
 *   `invalid` for redirect addresses it refuses.
 */
export async function editApp(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
  input: AppChanges,
): Promise<{ app: AppView; disconnected: number }> {
  assertManages(actor, true);
  assertConfirmed(actor);
  const id = parseId(appId);
  const name = nameSchema.parse(input.name);
  const scopes = scopesSchema.parse(input.scopes);
  return ctx.db.transaction(async (tx) => {
    const [found] = await tx
      .select({ kind: oauthApp.kind })
      .from(oauthApp)
      .where(and(eq(oauthApp.id, id), isNull(oauthApp.removedAt)))
      .for('update');
    if (!found) {
      throw notFoundError();
    }
    const redirectUris = checkRedirectUris(input.redirectUris, found.kind);
    const changed = firstRow(
      await tx
        .update(oauthApp)
        .set({ name, scopes, redirectUris })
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
    await recordEvent(
      ctx,
      {
        action: 'oauth_app_changed',
        actorUserId: actor.id,
        details: { app: id, name, scopes, redirectUris },
      },
      tx,
    );
    const [{ live } = { live: 0 }] = await tx
      .select({ live: count() })
      .from(oauthGrant)
      .where(and(eq(oauthGrant.appId, id), connectionLive()));
    return { app: { ...changed, connections: live }, disconnected: ended.length };
  });
}

/**
 * Gives a confidential app a new client secret; the old one stops working at
 * once.
 *
 * @param ctx - Service context.
 * @param actor - The acting user; needs `staff:manage`.
 * @param appId - Its ID.
 * @returns The new secret, shown this once.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `confirmation_required`; `not_found`, also
 *   for a public app.
 */
export async function renewAppSecret(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
): Promise<{ secret: string }> {
  assertManages(actor, true);
  assertConfirmed(actor);
  const id = parseId(appId);
  const secret = newClientSecret();
  await ctx.db.transaction(async (tx) => {
    const renewed = await tx
      .update(oauthApp)
      .set({
        secretHash: hashOAuthSecret(secret),
        secretStart: secret.slice(0, OAUTH_SECRET_START_LENGTH),
      })
      .where(
        and(eq(oauthApp.id, id), isNull(oauthApp.removedAt), eq(oauthApp.kind, 'confidential')),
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
 * @param actor - The acting user; needs `staff:manage`.
 * @param appId - Its ID.
 * @returns How many connections ended.
 * @throws {ServiceError} `forbidden`; `signed_in_as`; `not_found` for one that doesn't exist or
 *   was removed.
 */
export async function removeApp(
  ctx: ServiceContext,
  actor: Actor,
  appId: string,
): Promise<{ disconnected: number }> {
  assertManages(actor, true);
  const id = parseId(appId);
  return ctx.db.transaction(async (tx) => {
    const removed = await tx
      .update(oauthApp)
      .set({ removedAt: sql`now()`, removedBy: actor.id })
      .where(and(eq(oauthApp.id, id), isNull(oauthApp.removedAt)))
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
        details: { app: id, name: app.name, disconnected: ended.length },
      },
      tx,
    );
    return { disconnected: ended.length };
  });
}
