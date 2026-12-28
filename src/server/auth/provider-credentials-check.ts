/**
 * @file Asks a sign-in provider whether an OAuth client ID and secret are
 * right, before Settings saves them (decision 0096). There's no endpoint for
 * that, so it trades in a made-up authorization code, as a sign-in does with
 * a real one: a provider that knows the client refuses the code, and one
 * that doesn't refuses the client. Microsoft refuses such a code before it
 * looks at the client, so there Adiutor asks for a token of the app's own
 * instead, which it doesn't use. Nobody is signed in, and the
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
 * know the `callback` address, has no such app in the `directory`, was
 * `unreachable` (also when it's too busy or
 * fails itself), or gave an `unexpected` answer.
 */
export type ProviderCheckFailure =
  'refused' | 'callback' | 'directory' | 'unreachable' | 'unexpected';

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

/** What a provider answered. */
interface Answer {
  /** The `error`'s code, or `null` when it has none. */
  error: string | null;
  /** Whether it gave a token. */
  gaveToken: boolean;
}

/** How a provider is asked, and what its answers mean. */
interface TokenEndpoint {
  /** Its address, on the provider's own host; `{directory}` stands for the app's directory. */
  url: string;
  /**
   * The `error` of a made-up code, from a provider that looks at the client
   * first: the credentials are right. `null` for one that doesn't, which is
   * asked for a token of the app's own instead: they're right when it comes.
   */
  badCode: string | null;
  /** The `error` of a client it doesn't know or a wrong secret. */
  badClient: readonly string[];
  /** The `error` of a directory it doesn't know, or one without the app. */
  badDirectory: readonly string[];
}

/**
 * Each provider's token endpoint. GitHub documents its errors
 * (`incorrect_client_credentials`, and for an unknown client ID it answers
 * `Not Found`); Google's are OAuth's own (RFC 6749, section 5.2). Microsoft
 * gives an app a token of its own in the directory it belongs to
 * (`client_credentials`), for whatever the app itself was allowed (nothing,
 * as the guide sets it up); it answers `unauthorized_client` for an app that
 * isn't in the directory and `invalid_request` for a directory that doesn't
 * exist.
 */
const TOKEN_ENDPOINTS: Record<OAuthProvider, TokenEndpoint> = {
  github: {
    url: 'https://github.com/login/oauth/access_token',
    badCode: 'bad_verification_code',
    badClient: ['incorrect_client_credentials', 'Not Found'],
    badDirectory: [],
  },
  google: {
    url: 'https://oauth2.googleapis.com/token',
    badCode: 'invalid_grant',
    badClient: ['invalid_client', 'unauthorized_client'],
    badDirectory: [],
  },
  microsoft: {
    url: 'https://login.microsoftonline.com/{directory}/oauth2/v2.0/token',
    badCode: null,
    badClient: ['invalid_client'],
    badDirectory: ['unauthorized_client', 'invalid_request', 'invalid_tenant'],
  },
};

/** What an app asks for a token of its own with: whatever it was allowed itself. */
const OWN_TOKEN = {
  grant_type: 'client_credentials',
  scope: 'https://graph.microsoft.com/.default',
};

/** The `error` GitHub and Google give for a callback address that isn't registered. */
const BAD_CALLBACK = 'redirect_uri_mismatch';

/**
 * Reads what a token endpoint answered. A token is only noticed, never kept.
 *
 * @param response - The answer.
 * @returns The error's code, and whether there's a token.
 */
async function answerOf(response: Response): Promise<Answer> {
  const body: unknown = await response.json().catch(() => null);
  const { error, access_token: token } = (
    typeof body === 'object' && body !== null ? body : {}
  ) as { error?: unknown; access_token?: unknown };
  return {
    error: typeof error === 'string' ? error : null,
    gaveToken: response.ok && typeof token === 'string' && token !== '',
  };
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
  const { url, badCode, badClient, badDirectory } = TOKEN_ENDPOINTS[provider];
  const asked =
    badCode === null
      ? OWN_TOKEN
      : { grant_type: 'authorization_code', redirect_uri: callbackUrl, code: MADE_UP_CODE };
  let response: Response;
  let answer: Answer;
  try {
    response = await fetch(
      url.replace('{directory}', encodeURIComponent(credentials.directory?.id ?? '')),
      {
        method: 'POST',
        headers: { Accept: 'application/json', 'User-Agent': 'Adiutor' },
        body: new URLSearchParams({
          ...asked,
          client_id: credentials.clientId,
          client_secret: credentials.clientSecret,
        }),
        // The secret goes to this address only.
        redirect: 'error',
        signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
      },
    );
    answer = await answerOf(response);
  } catch {
    throw new ProviderCheckError('unreachable');
  }
  const { error, gaveToken } = answer;
  if (badCode === null ? error === null && gaveToken : error === badCode) {
    return;
  }
  if (error !== null && badClient.includes(error)) {
    throw new ProviderCheckError('refused');
  }
  if (error !== null && badDirectory.includes(error)) {
    throw new ProviderCheckError('directory');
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
