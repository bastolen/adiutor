/**
 * @file Asks a sign-in provider whether an OAuth client ID and secret are
 * right, before Settings saves them (decision 0096). There's no endpoint for
 * that, so it trades in a made-up authorization code, as a sign-in does with
 * a real one: a provider that knows the client refuses the code, and one
 * that doesn't refuses the client. Nothing is signed in to, and the
 * provider's answer is never shown or logged, only its kind.
 */
import { type OAuthProvider, PROVIDER_LABELS } from '@/lib/sign-in/oauth-providers';
import type { ProviderCredentials } from '@/lib/sign-in/providers';

/** How long a provider gets to answer, in milliseconds. */
const CHECK_TIMEOUT_MS = 8_000;

/** The code that's traded in: never one a provider gave. */
const MADE_UP_CODE = 'adiutor-checks-these-credentials';

/**
 * Why credentials couldn't be saved: the provider `refused` them, doesn't
 * know the `callback` address, was `unreachable` (also when it's too busy or
 * fails itself), or gave an `unexpected` answer.
 */
export type ProviderCheckFailure = 'refused' | 'callback' | 'unreachable' | 'unexpected';

/** A provider that didn't accept the credentials. */
export class ProviderCheckError extends Error {
  /** Why. */
  readonly failure: ProviderCheckFailure;

  /**
   * Creates the error.
   *
   * @param failure - Why.
   */
  constructor(failure: ProviderCheckFailure) {
    super(`The sign-in provider's check failed: ${failure}.`);
    this.name = 'ProviderCheckError';
    this.failure = failure;
  }
}

/** Where a provider trades codes for tokens, and what its refusals mean. */
interface TokenEndpoint {
  /** Its address. */
  url: string;
  /** The `error` of a code it didn't give: the credentials are right. */
  badCode: readonly string[];
  /** The `error` of a client it doesn't know or a wrong secret. */
  badClient: readonly string[];
}

/**
 * Each provider's token endpoint. GitHub documents its errors
 * (`incorrect_client_credentials`, and for an unknown client ID it answers
 * `Not Found`); Google's are OAuth's own (RFC 6749, section 5.2).
 */
const TOKEN_ENDPOINTS: Record<OAuthProvider, TokenEndpoint> = {
  github: {
    url: 'https://github.com/login/oauth/access_token',
    badCode: ['bad_verification_code'],
    badClient: ['incorrect_client_credentials', 'Not Found'],
  },
  google: {
    url: 'https://oauth2.googleapis.com/token',
    badCode: ['invalid_grant'],
    badClient: ['invalid_client', 'unauthorized_client'],
  },
};

/** The `error` both providers give for a callback address that isn't registered. */
const BAD_CALLBACK = 'redirect_uri_mismatch';

/**
 * Reads the `error` of a token endpoint's answer.
 *
 * @param response - The answer.
 * @returns The error's code, or `null` when it has none.
 */
async function errorOf(response: Response): Promise<string | null> {
  const body: unknown = await response.json().catch(() => null);
  const error =
    typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : null;
  return typeof error === 'string' ? error : null;
}

/** Checks a provider's credentials; the tests give their own. */
export type CheckProviderCredentials = typeof checkProviderCredentials;

/**
 * Checks a client ID and secret with their provider.
 *
 * @param provider - The provider.
 * @param credentials - The client ID and secret.
 * @param callbackUrl - Where the provider sends people back to.
 * @throws {ProviderCheckError} When the provider didn't accept them.
 */
export async function checkProviderCredentials(
  provider: OAuthProvider,
  credentials: ProviderCredentials,
  callbackUrl: string,
): Promise<void> {
  const { url, badCode, badClient } = TOKEN_ENDPOINTS[provider];
  let response: Response;
  let error: string | null;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'User-Agent': 'Adiutor' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
        redirect_uri: callbackUrl,
        code: MADE_UP_CODE,
      }),
      // The secret goes to this address only.
      redirect: 'error',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    error = await errorOf(response);
  } catch {
    throw new ProviderCheckError('unreachable');
  }
  if (error !== null && badCode.includes(error)) {
    return;
  }
  if (error !== null && badClient.includes(error)) {
    throw new ProviderCheckError('refused');
  }
  if (error === BAD_CALLBACK) {
    throw new ProviderCheckError('callback');
  }
  const busy = response.status === 429 || response.status >= 500;
  throw new ProviderCheckError(busy ? 'unreachable' : 'unexpected');
}

/**
 * Why a check failed, for `checkBeforeSaving`.
 *
 * @param error - What it threw.
 * @returns The failure, or `null` for anything else.
 */
export function providerCheckFailureOf(error: unknown): ProviderCheckFailure | null {
  return error instanceof ProviderCheckError ? error.failure : null;
}

/**
 * What the log calls a provider's credentials (`checkBeforeSaving`).
 *
 * @param provider - The provider.
 * @returns E.g. "GitHub sign-in".
 */
export const checkedName = (provider: OAuthProvider) => `${PROVIDER_LABELS[provider]} sign-in`;
