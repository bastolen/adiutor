/**
 * @file The anchors of the account's cards that links arrive at, and the
 * addresses that end in them. Cards that took over others keep their anchors
 * as former ones (`Card`'s `formerIds`), since emails already sent link to
 * them.
 */
import { withSection } from '@/lib/redirect';

/** The anchor of the Profile tab's card, where verifying the address ends. */
export const PROFILE_SECTION = 'profile';

/** Former anchors of the Profile card: the email address had a card of its own. */
export const FORMER_PROFILE_SECTIONS = ['email'] as const;

/**
 * Where the email verification link comes back to: the Profile card, saying
 * it worked (Better Auth adds `error=<code>` before the anchor when it
 * didn't).
 */
export const VERIFIED_RETURN_PATH = withSection('/account?verified=1', PROFILE_SECTION);
