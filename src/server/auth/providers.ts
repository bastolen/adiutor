/**
 * @file Which sign-in providers are on, and with which credentials (decision
 * 0096): the server's environment first (`environmentCredentials`), then
 * what a staff Admin saved in Settings (`sign_in.github` and the like).
 * Read for each request, so a change in Settings counts at once, without a
 * restart, on every server. Free of `server-only`, since Better Auth's
 * configuration reads the providers through the auth guards.
 */
import type { DatabaseOrTransaction } from '@/db';
import type { ProviderAvailability } from '@/lib/authz/mfa';
import { MFA_PROVIDERS, OAUTH_PROVIDERS, type OAuthProvider } from '@/lib/sign-in/oauth-providers';
import {
  type CredentialsByProvider,
  environmentCredentials,
  type ProviderCredentials,
} from '@/lib/sign-in/providers';

import { openSecret } from '../sealed-secrets';
import { readSettings } from '../settings';

/** The setting that holds each provider's credentials. */
export const PROVIDER_SETTINGS = {
  github: 'sign_in.github',
  google: 'sign_in.google',
  microsoft: 'sign_in.microsoft',
} as const satisfies Record<OAuthProvider, string>;

/**
 * Reads the credentials of some providers as Settings keeps them, for those
 * the environment doesn't choose; without a query when it chooses them all.
 *
 * @param db - Database client or transaction.
 * @param providers - The providers to read.
 * @returns The saved credentials by provider, their secrets still encrypted.
 */
async function readSaved(
  db: DatabaseOrTransaction,
  providers: readonly OAuthProvider[],
): Promise<Map<OAuthProvider, ProviderCredentials>> {
  const open = providers.filter((provider) => !environmentCredentials[provider]);
  if (open.length === 0) {
    return new Map();
  }
  const settings = await readSettings(
    db,
    open.map((provider) => PROVIDER_SETTINGS[provider]),
  );
  return new Map(
    open.flatMap((provider) => {
      const saved = settings[PROVIDER_SETTINGS[provider]];
      return saved ? [[provider, saved] as const] : [];
    }),
  );
}

/**
 * Which of some providers are on, in the order given.
 *
 * @param db - Database client or transaction.
 * @param providers - The providers to look at.
 * @returns Those with credentials from the environment or Settings.
 */
async function turnedOn<P extends OAuthProvider>(
  db: DatabaseOrTransaction,
  providers: readonly P[],
): Promise<P[]> {
  const saved = await readSaved(db, providers);
  return providers.filter(
    (provider) => environmentCredentials[provider] !== null || saved.has(provider),
  );
}

/**
 * The providers people can sign in with now, in the order of `OAUTH_PROVIDERS`.
 *
 * @param db - Database client or transaction.
 * @returns The providers.
 */
export function loadSignInProviders(db: DatabaseOrTransaction): Promise<OAuthProvider[]> {
  return turnedOn(db, OAUTH_PROVIDERS);
}

/**
 * The providers that can prove MFA and are on now, for the MFA rules in
 * `src/lib/authz/mfa/`: provider MFA only counts for these. The signed-in
 * user's are loaded with them (`Actor.availableProviders`), and so are
 * those `loadMfaContext` judges someone with.
 *
 * @param db - Database client or transaction.
 * @returns The providers.
 */
export function loadAvailableProviders(db: DatabaseOrTransaction): Promise<ProviderAvailability> {
  return turnedOn(db, MFA_PROVIDERS);
}

/**
 * The credentials of the providers that are on, ready to sign in with. A
 * saved secret that can't be decrypted (the auth secret it was saved with is
 * gone) leaves its provider out and is logged, so the others still work.
 *
 * @param db - Database client or transaction.
 * @returns The credentials, or `null` for a provider that can't be used.
 */
export async function openProviderCredentials(
  db: DatabaseOrTransaction,
): Promise<CredentialsByProvider> {
  const saved = await readSaved(db, OAUTH_PROVIDERS);
  /**
   * One provider's credentials.
   *
   * @param provider - The provider.
   * @returns The environment's, else the saved ones with their secret decrypted.
   */
  const open = async (provider: OAuthProvider): Promise<ProviderCredentials | null> => {
    const stored = saved.get(provider);
    if (!stored) {
      return environmentCredentials[provider];
    }
    try {
      return { ...stored, clientSecret: await openSecret(stored.clientSecret) };
    } catch {
      // eslint-disable-next-line no-console -- An operator should know why the provider's sign-in fails; no value in it.
      console.error(`The client secret of ${provider} sign-in could not be decrypted.`);
      return null;
    }
  };
  const opened = await Promise.all(
    OAUTH_PROVIDERS.map(async (provider) => [provider, await open(provider)] as const),
  );
  return Object.fromEntries(opened) as CredentialsByProvider;
}
