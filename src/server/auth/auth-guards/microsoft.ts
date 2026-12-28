/**
 * @file Signing in with Microsoft (decision 0105), and which of its email
 * addresses count. Anyone who runs a Microsoft directory can give an account
 * in it any address, someone else's too, so an address from Microsoft finds
 * an Adiutor account only when Microsoft says the owner of its domain was
 * verified (the optional `xms_edov` claim). Without that, someone signs in
 * another way first and connects Microsoft on their Security page.
 */
import { getOAuthState } from 'better-auth/api';
import { microsoft } from 'better-auth/social-providers';

import type { ProviderCredentials } from '@/lib/sign-in/providers';

/** The options every provider is set up with. */
interface SharedOptions {
  /** Whether nobody can sign up with it. */
  disableSignUp: boolean;
  /** Whether a token from the browser is refused. */
  disableIdTokenSignIn: boolean;
}

/** What Better Auth is told about the address of a Microsoft account. */
interface MicrosoftAddress {
  /** The address, or one that belongs to nobody. */
  email: string;
  /** Whether the account may be connected by it. */
  emailVerified: boolean;
}

/** The values Microsoft sends `xms_edov` with when the domain's owner was verified. */
const VERIFIED: ReadonlySet<unknown> = new Set([true, 1, '1', 'true']);

/**
 * Whether this request comes back from connecting an account on the Security
 * page, which Better Auth's stored state says (the browser can't change it).
 *
 * @returns Whether a signed-in user is connecting an account.
 */
async function isConnecting(): Promise<boolean> {
  return Boolean((await getOAuthState())?.link);
}

/**
 * Decides what Better Auth may believe about a Microsoft account's address:
 *
 * - Connecting from the Security page, the address decides nothing: the
 *   person is signed in and has just signed in to the Microsoft account too,
 *   so it may be connected (Better Auth asks for `emailVerified` there).
 * - Signing in, only an address whose domain is verified counts, as the
 *   other providers' verified addresses do (decision 0002). Any other one is
 *   replaced by an address nobody can have, so it never reaches a lookup: it
 *   finds no account, and the answer is the same whether or not someone has
 *   an account with it. An account that's connected already is found by its
 *   ID, so it still signs in, also when Microsoft sends no address.
 *
 * `email_verified` and `verified_primary_email`, which Better Auth would
 * take by itself, never count: the first isn't among the claims Microsoft
 * keeps a directory's admins from writing themselves.
 *
 * @param profile - The claims of Microsoft's ID token, unchecked.
 * @param profile.oid - The account's ID.
 * @param profile.email - Its address, if it has one.
 * @param profile.xms_edov - Whether the owner of the address's domain was verified.
 * @returns The address and whether it counts.
 */
export async function microsoftAddress(profile: {
  oid: string;
  email?: unknown;
  xms_edov?: unknown;
}): Promise<MicrosoftAddress> {
  const email = typeof profile.email === 'string' && profile.email ? profile.email : null;
  // `.invalid` is reserved: no mailbox, so no account, can have an address there (RFC 2606).
  const nobodys = `${profile.oid}@unverified.invalid`;
  if (await isConnecting()) {
    return { email: email ?? nobodys, emailVerified: true };
  }
  return email !== null && VERIFIED.has(profile.xms_edov)
    ? { email, emailVerified: true }
    : { email: nobodys, emailVerified: false };
}

/**
 * Better Auth's Microsoft provider: for accounts of one directory or of any
 * (Microsoft's `common`), asking only who someone is and their address, not
 * for the permission to read their profile (its picture) or to come back
 * later (a refresh token), which Better Auth asks for by default.
 *
 * @param credentials - The client ID and secret, and the directory.
 * @param shared - The options every provider is set up with.
 * @returns The provider.
 */
export default function microsoftProvider(credentials: ProviderCredentials, shared: SharedOptions) {
  const { clientId, clientSecret, directory } = credentials;
  const provider = microsoft({
    ...shared,
    clientId,
    clientSecret,
    tenantId: directory?.only ? directory.id : 'common',
    disableDefaultScope: true,
    scope: ['openid', 'profile', 'email'],
    disableProfilePhoto: true,
    /**
     * See {@link microsoftAddress}.
     *
     * @param profile - The claims of the ID token.
     * @returns The address and whether it counts.
     */
    mapProfileToUser: async (profile) => ({ ...(await microsoftAddress(profile)) }),
  });
  if (!directory?.only) {
    return provider;
  }
  return {
    ...provider,
    /**
     * Refuses an account of any other directory. Asking at the directory's
     * own address should have Microsoft refuse it already, but someone can
     * change the address their browser is sent to, so the directory the ID
     * token names (`tid`) decides.
     *
     * @param token - What Microsoft gave for the code.
     * @returns Who signed in, or `null` for an account of another directory.
     */
    getUserInfo: async (token: Parameters<typeof provider.getUserInfo>[0]) => {
      const info = await provider.getUserInfo(token);
      const tid: unknown = info?.data.tid;
      return typeof tid === 'string' && tid.toLowerCase() === directory.id.toLowerCase()
        ? info
        : null;
    },
  };
}
