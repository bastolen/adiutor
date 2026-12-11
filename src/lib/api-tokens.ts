/**
 * @file What the API's access tokens are (decision 0081): their prefix, their
 * scopes and how long they may last. Free of server code, so the account
 * page can use it too.
 */

/** What every access token starts with, so a secret scanner can find a leaked one. */
export const API_TOKEN_PREFIX = 'ad_';

/** How many characters of a token are kept and shown, prefix included, to tell tokens apart. */
export const API_TOKEN_START_LENGTH = 8;

/**
 * What a token may do: `read` everything its owner may read, and `write`,
 * change what its owner may change (only `read` is served yet).
 */
export const API_SCOPES = ['read', 'write'] as const;

/** One of {@link API_SCOPES}. */
export type ApiScope = (typeof API_SCOPES)[number];

/** How many days a token may last; there's no token without an end. */
export const API_TOKEN_LIFETIMES = [30, 90, 365] as const;

/** One of {@link API_TOKEN_LIFETIMES}. */
export type ApiTokenLifetime = (typeof API_TOKEN_LIFETIMES)[number];

/** The longest name a token may have. */
export const MAX_API_TOKEN_NAME_LENGTH = 100;

/** The most tokens one person may have that are still in use. */
export const MAX_API_TOKENS_PER_USER = 25;

/**
 * Whether a value is one of {@link API_SCOPES}.
 *
 * @param value - The value.
 * @returns Whether it's a scope.
 */
export function isApiScope(value: unknown): value is ApiScope {
  return (API_SCOPES as readonly unknown[]).includes(value);
}

/**
 * Whether a value is one of {@link API_TOKEN_LIFETIMES}.
 *
 * @param value - The value.
 * @returns Whether it's a lifetime.
 */
export function isApiTokenLifetime(value: unknown): value is ApiTokenLifetime {
  return (API_TOKEN_LIFETIMES as readonly unknown[]).includes(value);
}
