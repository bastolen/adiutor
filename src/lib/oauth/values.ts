/**
 * @file What OAuth for registered apps is made of (decision 0086): the kinds
 * of app, how long a connection and its tokens last, and the limits on an
 * app's fields. Free of server code, so the dialogs and the consent page use
 * it too.
 */

/**
 * The kinds of app: `confidential` keeps a client secret on a server it runs;
 * `public` is a native or command-line app that can't keep one, and proves
 * itself with PKCE alone.
 */
export const OAUTH_APP_KINDS = ['confidential', 'public'] as const;

/** One of {@link OAUTH_APP_KINDS}. */
export type OAuthAppKind = (typeof OAUTH_APP_KINDS)[number];

/** What every client secret starts with, so a secret scanner can find a leaked one. */
export const OAUTH_CLIENT_SECRET_PREFIX = 'ads_';

/** What every refresh token starts with, so a secret scanner can find a leaked one. */
export const OAUTH_REFRESH_TOKEN_PREFIX = 'adr_';

/** How many characters of a client secret are kept and shown, prefix included. */
export const OAUTH_SECRET_START_LENGTH = 8;

/** The longest name an app may have. */
export const MAX_OAUTH_APP_NAME_LENGTH = 100;

/** The most redirect addresses an app may have. */
export const MAX_REDIRECT_URIS = 10;

/** The longest redirect address. */
export const MAX_REDIRECT_URI_LENGTH = 1000;

/** The most apps of the staff's that may be registered and not removed; a company's don't count. */
export const MAX_OAUTH_APPS = 50;

/** The most apps one company may have registered and not removed (decision 0106). */
export const MAX_COMPANY_OAUTH_APPS = 10;

/** The most connections one person may have that are still live. */
export const MAX_CONNECTIONS_PER_USER = 25;

/**
 * How long a connection may last, as the consent page offers it: days, or
 * `none` for no fixed end. Every connection also ends after
 * {@link CONNECTION_IDLE_DAYS} without use.
 */
export const CONNECTION_LIFETIMES = ['30', '90', '365', 'none'] as const;

/** One of {@link CONNECTION_LIFETIMES}. */
export type ConnectionLifetime = (typeof CONNECTION_LIFETIMES)[number];

/** The lifetime the consent page starts with. */
export const DEFAULT_CONNECTION_LIFETIME: ConnectionLifetime = '90';

/** A connection that isn't used for this many days ends, whatever its lifetime. */
export const CONNECTION_IDLE_DAYS = 90;

/** How long an app's access token lasts, in seconds. */
export const OAUTH_ACCESS_TOKEN_SECONDS = 60 * 60;

/** How long an authorization code may wait to be exchanged, in seconds. */
export const OAUTH_CODE_SECONDS = 120;

/**
 * Whether a value is one of {@link OAUTH_APP_KINDS}.
 *
 * @param value - The value.
 * @returns Whether it's a kind.
 */
export function isOAuthAppKind(value: unknown): value is OAuthAppKind {
  return (OAUTH_APP_KINDS as readonly unknown[]).includes(value);
}

/**
 * Whether a value is one of {@link CONNECTION_LIFETIMES}.
 *
 * @param value - The value.
 * @returns Whether it's a lifetime.
 */
export function isConnectionLifetime(value: unknown): value is ConnectionLifetime {
  return (CONNECTION_LIFETIMES as readonly unknown[]).includes(value);
}

/**
 * When a connection made now with a lifetime ends, before the rule on use.
 *
 * @param lifetime - The lifetime chosen.
 * @param now - When it's made.
 * @returns The end, or `null` for none.
 */
export function connectionEnd(lifetime: ConnectionLifetime, now: Date): Date | null {
  if (lifetime === 'none') {
    return null;
  }
  return new Date(now.getTime() + Number(lifetime) * 24 * 60 * 60 * 1000);
}
