/**
 * @file Who a copy of a company's data is read as (decision 0102): an Admin
 * of that one company and nothing else, made for the copy. Never the person
 * who asked: someone who is Admin at two companies, or on the staff, would
 * otherwise get what only they may see in this company's copy. The services
 * the pages use then decide what's in it, exactly as they do for the
 * company's own people.
 */
import type { Actor } from '../actor';

/**
 * The reader's ID: the UUID of all zeros, which no account has (every ID is
 * a UUIDv7). A change checks its actor's own row (`assertStillManages`), so
 * this reader can never make one.
 */
const NOBODY = '00000000-0000-0000-0000-000000000000';

/**
 * Makes the reader of a copy.
 *
 * @param companyId - The one company they read, also while it's deactivated.
 * @returns The reader.
 */
export default function copyReader(companyId: string): Actor {
  return {
    id: NOBODY,
    name: '',
    email: '',
    emailVerified: false,
    platformRole: null,
    memberships: { [companyId]: 'admin' },
    readsForCopyOf: companyId,
    mfaEnabled: false,
    mfaRole: null,
    mfaState: {
      twoFactorEnabled: false,
      authenticator: false,
      passkeyCount: 0,
      hasPassword: false,
      providerAccounts: [],
    },
    availableProviders: [],
    mfaRequired: false,
    canConfirmSessions: false,
    sessionMfaVerified: false,
    fromRequestLink: false,
    mfaConfirmedUntil: null,
    strongMfa: false,
    strongMfaConfirmedUntil: null,
    signedInAt: null,
    sessionId: null,
    deactivatedAt: null,
    allowStaffSignIn: false,
    timeZone: null,
    signedInAs: null,
  };
}
