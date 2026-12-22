/**
 * @file Who a copy of a company's data is read as: for the company's copy
 * (decision 0102) an Admin of that one company and nothing else, made for
 * the copy; for the staff's copy (decision 0103) a staff Admin made for it.
 * Never the person who asked: someone who is Admin at two companies, or on
 * the staff, would otherwise get what only they may see in this company's
 * copy. The services the pages use then decide what's in it, exactly as they
 * do for the company's own people, or for a staff Admin. The staff's reader
 * sees every company; the copy itself reads only this company's requests and
 * the projects it has access to (`collect.ts`).
 */
import type { CompanyCopyKind } from '@/lib/company-copy';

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
 * @param companyId - The one company the company's copy reads, also while it's deactivated.
 * @param kind - Whose copy: the company's reads as an Admin of it, the staff's as a staff Admin.
 * @returns The reader.
 */
export default function copyReader(companyId: string, kind: CompanyCopyKind = 'company'): Actor {
  const staff = kind === 'staff';
  return {
    id: NOBODY,
    name: '',
    email: '',
    emailVerified: false,
    platformRole: staff ? 'platform_admin' : null,
    memberships: staff ? {} : { [companyId]: 'admin' },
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
