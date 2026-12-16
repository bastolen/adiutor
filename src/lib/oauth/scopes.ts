/**
 * @file The scopes an app asks for (decision 0086): the API's own (`read`,
 * `write`), written as OAuth writes them, separated by spaces.
 */
import { API_SCOPES, type ApiScope, isApiScope } from '../api-tokens';

/** The scopes an app gets when it asks for none. */
export const DEFAULT_OAUTH_SCOPES: readonly ApiScope[] = ['read'];

/** The longest `scope` parameter read. */
const MAX_SCOPE_PARAM_LENGTH = 200;

/**
 * Reads the `scope` parameter: scopes separated by spaces, in any order.
 *
 * @param value - The parameter, if sent.
 * @returns The scopes in their own order, {@link DEFAULT_OAUTH_SCOPES} when none is sent, or
 *   `null` when one isn't a scope.
 */
export function parseScopeParam(value: string | null | undefined): ApiScope[] | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') {
    return [...DEFAULT_OAUTH_SCOPES];
  }
  if (trimmed.length > MAX_SCOPE_PARAM_LENGTH) {
    return null;
  }
  const asked = trimmed.split(/ +/);
  if (!asked.every(isApiScope)) {
    return null;
  }
  return API_SCOPES.filter((scope) => asked.includes(scope));
}

/**
 * Writes scopes as OAuth does.
 *
 * @param scopes - The scopes.
 * @returns E.g. `read write`.
 */
export function scopeParam(scopes: readonly ApiScope[]): string {
  return scopes.join(' ');
}

/**
 * Whether some scopes are all among others.
 *
 * @param scopes - The scopes asked for.
 * @param allowed - The scopes allowed.
 * @returns Whether every one is allowed.
 */
export function scopesWithin(scopes: readonly ApiScope[], allowed: readonly ApiScope[]): boolean {
  return scopes.every((scope) => allowed.includes(scope));
}
