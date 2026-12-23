/**
 * @file The sign-in providers Better Auth uses for a request (decision
 * 0096). Better Auth builds its providers once, when it starts, but a staff
 * Admin can change them in Settings, so its configuration has none: for the
 * endpoints that use a provider, the before-hook in `src/lib/auth.ts` sets
 * the ones that are on now, on the request's own context. Like the app name
 * (`sign-in-app-name.ts`), it's never returned as a context change.
 */
import type { AuthContext } from 'better-auth';
import { github, google } from 'better-auth/social-providers';

import { db } from '@/db';

import { openProviderCredentials } from '../providers';
import microsoftProvider from './microsoft';
import type { AuthGuardContext } from './paths';

/** Better Auth's providers, as a request's context holds them. */
type SocialProviders = AuthContext['socialProviders'];

/** The open endpoints that use a provider: starting a sign-in, coming back, and connecting one. */
export const SOCIAL_PROVIDER_PATHS: ReadonlySet<string> = new Set([
  '/sign-in/social',
  '/callback/:id',
  '/link-social',
]);

/**
 * What every provider is set up with: nobody signs up with one (an existing
 * user is matched by their provider-verified email address), and only the
 * redirect flow is used, so nobody signs in with a token from the browser.
 */
const PROVIDER_OPTIONS = { disableSignUp: true, disableIdTokenSignIn: true } as const;

/**
 * The providers for a request that uses one.
 *
 * @param ctx - The Better Auth request.
 * @returns The providers that are on now, or nothing for any other endpoint.
 */
export async function socialProvidersFor(
  ctx: AuthGuardContext,
): Promise<SocialProviders | undefined> {
  if (!ctx.path || !SOCIAL_PROVIDER_PATHS.has(ctx.path)) {
    return undefined;
  }
  const credentials = await openProviderCredentials(db);
  return [
    ...(credentials.github ? [github({ ...credentials.github, ...PROVIDER_OPTIONS })] : []),
    ...(credentials.google ? [google({ ...credentials.google, ...PROVIDER_OPTIONS })] : []),
    ...(credentials.microsoft ? [microsoftProvider(credentials.microsoft, PROVIDER_OPTIONS)] : []),
  ] as SocialProviders;
}
