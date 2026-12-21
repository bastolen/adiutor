/**
 * @file The queued email that tells a staff Admin that signing in with GitHub
 * or Google was set up, changed or turned off (`sign-in-provider-changed`),
 * one job per staff Admin (`tellStaffAdminsOfProviderChange` in
 * `src/server/auth/provider-notice.ts`). Its payload holds IDs, the provider
 * and what happened only; names and addresses are read when it's sent.
 */
import { z } from 'zod';

import { OAUTH_PROVIDERS, SIGN_IN_PROVIDER_CHANGES } from '@/lib/sign-in/oauth-providers';

import { defineQueuedKind } from './define';

/** The "signing in with a provider changed" email to one staff Admin. */
export const signInProviderChangedJob = defineQueuedKind({
  name: 'sign-in-provider-changed',
  // Tells the staff Admins how people can get in now, so nobody may silence it.
  pausable: false,
  payload: z.object({
    /** The staff Admin to tell. */
    recipientId: z.uuid(),
    /** The staff Admin who changed it. */
    byUserId: z.uuid(),
    /** The provider. */
    provider: z.enum(OAUTH_PROVIDERS),
    /** What happened to its sign-in. */
    change: z.enum(SIGN_IN_PROVIDER_CHANGES),
  }),
});

/** What a `sign-in-provider-changed` job is about. */
export type SignInProviderChangedPayload = z.infer<typeof signInProviderChangedJob.payload>;
