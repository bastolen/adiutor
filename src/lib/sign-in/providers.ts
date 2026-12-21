/**
 * @file The sign-in providers' credentials the server's environment gives
 * (`GITHUB_CLIENT_ID` with `GITHUB_CLIENT_SECRET`, and Google's). They win
 * over the ones a staff Admin saves in Settings (decision 0096), so whether a
 * provider's sign-in is on is only known from both: ask
 * `src/server/auth/providers.ts`, never this file alone.
 */
import { env } from '../env';
import type { OAuthProvider } from './oauth-providers';

/** A provider's OAuth credentials, both set. */
export interface ProviderCredentials {
  /** The OAuth client ID. */
  clientId: string;
  /** The OAuth client secret. */
  clientSecret: string;
}

/** Each provider's credentials from one source, or `null` when it gives none. */
export type CredentialsByProvider = Record<OAuthProvider, ProviderCredentials | null>;

/**
 * Pairs a provider's client ID and secret when both are set.
 *
 * @param clientId - The client ID from the environment, if set.
 * @param clientSecret - The client secret from the environment, if set.
 * @returns The credentials, or `null` when either is missing.
 */
function credentials(
  clientId: string | undefined,
  clientSecret: string | undefined,
): ProviderCredentials | null {
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * Each provider's credentials from the environment, or `null` when they
 * aren't both set (then Settings decides). A new provider needs its
 * credentials read here. (The integration tests change it, to have Settings
 * decide; see `turnOffGitHubSignIn`.)
 */
export const environmentCredentials: CredentialsByProvider = {
  github: credentials(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET),
  google: credentials(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET),
};
