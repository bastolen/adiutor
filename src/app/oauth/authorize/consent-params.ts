/**
 * @file The parameters of an app's authorization request (decision 0086),
 * read from the consent page's address or its form, and the page's address
 * built back from them, for the step-up page to come back to. Only the
 * parameters OAuth defines are read and written, each encoded.
 */
import field from '@/lib/form-data';
import { type SearchParams, searchParam } from '@/lib/search-params';
import type { AuthorizeParams } from '@/server/oauth';

/** The consent page's path. */
export const CONSENT_PATH = '/oauth/authorize';

/** Each parameter's name in the address and the form. */
const NAMES = {
  responseType: 'response_type',
  clientId: 'client_id',
  redirectUri: 'redirect_uri',
  scope: 'scope',
  state: 'state',
  codeChallenge: 'code_challenge',
  codeChallengeMethod: 'code_challenge_method',
} as const satisfies Record<keyof AuthorizeParams, string>;

/** The parameters, as their names in the address. */
const KEYS = Object.keys(NAMES) as (keyof AuthorizeParams)[];

/**
 * Reads the parameters from the consent page's address. A parameter given
 * twice counts as missing, so the request is refused rather than one copy
 * picked (RFC 6749 §3.1).
 *
 * @param query - The page's query string.
 * @returns The parameters.
 */
export function paramsFromQuery(query: SearchParams): AuthorizeParams {
  return Object.fromEntries(KEYS.map((key) => [key, searchParam(query[NAMES[key]])]));
}

/**
 * Reads the parameters from the consent form's hidden fields.
 *
 * @param formData - The form.
 * @returns The parameters; an empty field counts as missing.
 */
export function paramsFromForm(formData: FormData): AuthorizeParams {
  return Object.fromEntries(KEYS.map((key) => [key, field(formData, NAMES[key]) || undefined]));
}

/**
 * The parameters as fields, in the address's names, for the form's hidden
 * fields and the page's address.
 *
 * @param params - The parameters.
 * @returns Each one that's given, as `[name, value]`.
 */
export function paramFields(params: AuthorizeParams): [string, string][] {
  return KEYS.flatMap((key) => {
    const value = params[key];
    return value === undefined ? [] : [[NAMES[key], value]];
  });
}

/**
 * The consent page's address for a request, built from its parameters
 * alone and encoded, so the step-up page comes back to the same request.
 *
 * @param params - The parameters.
 * @returns The path with its query, e.g. `/oauth/authorize?response_type=code&…`.
 */
export function consentPath(params: AuthorizeParams): string {
  return `${CONSENT_PATH}?${new URLSearchParams(paramFields(params)).toString()}`;
}
