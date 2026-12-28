/**
 * @file The sign-in providers' credentials the server's environment gives
 * (`GITHUB_CLIENT_ID` with `GITHUB_CLIENT_SECRET`, and Google's and Microsoft's). They win
 * over the ones a staff Admin saves in Settings (decision 0096), so whether a
 * provider's sign-in is on is only known from both: ask
 * `src/server/auth/providers.ts`, never this file alone.
 */
import { env } from '../env';
import type { OAuthProvider } from './oauth-providers';

/** A directory at a provider whose accounts live in them (a Microsoft tenant). */
export interface ProviderDirectory {
  /** Its ID, a GUID. */
  id: string;
  /** Whether only its own accounts may sign in, instead of any directory's. */
  only: boolean;
}

/** A provider's OAuth credentials, both set. */
export interface ProviderCredentials {
  /** The OAuth client ID. */
  clientId: string;
  /** The OAuth client secret. */
  clientSecret: string;
  /**
   * The directory the app belongs to, for a provider that has them
   * (`hasDirectories`). Without one, accounts of any directory may sign in.
   */
  directory?: ProviderDirectory;
}

/** Each provider's credentials from one source, or `null` when it gives none. */
export type CredentialsByProvider = Record<OAuthProvider, ProviderCredentials | null>;

/**
 * Pairs a provider's client ID and secret when both are set.
 *
 * @param clientId - The client ID from the environment, if set.
 * @param clientSecret - The client secret from the environment, if set.
 * @param directoryId - The only directory whose accounts may sign in, if set.
 * @returns The credentials, or `null` when the ID or secret is missing.
 */
function credentials(
  clientId: string | undefined,
  clientSecret: string | undefined,
  directoryId?: string,
): ProviderCredentials | null {
  if (!clientId || !clientSecret) {
    return null;
  }
  return {
    clientId,
    clientSecret,
    ...(directoryId && { directory: { id: directoryId, only: true } }),
  };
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
  microsoft: credentials(
    env.MICROSOFT_CLIENT_ID,
    env.MICROSOFT_CLIENT_SECRET,
    env.MICROSOFT_TENANT_ID,
  ),
};
