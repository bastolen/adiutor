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

/** The anchor of the Preferences tab's language, time zone and time format, where the page reloads after a change. */
export const LANGUAGE_AND_TIME_SECTION = 'language-and-time';

/**
 * The anchor of the Preferences tab's Emails card, which the footers of those
 * emails link to (`REQUEST_EMAILS_PATH` in `src/emails/request-update.tsx`,
 * `HOURS_EMAILS_PATH` in `src/emails/hours-notice.tsx`).
 */
export const EMAILS_SECTION = 'emails';

/** Former anchors of the Emails card, which emails sent before link to: each kind had a card of its own. */
export const FORMER_EMAILS_SECTIONS = [
  'request-emails',
  'new-request-emails',
  'hours-emails',
] as const;

/**
 * The anchor of the Security page's Sign-in card, which the security email
 * after a staff member signed in as the user links to (`NOTICE_SECTIONS` in
 * `src/emails/security-notice.tsx`).
 */
export const SIGN_IN_SECTION = 'sign-in';

/** Former anchors of the Sign-in card: the password and sign-ins by staff each had a card of their own. */
export const FORMER_SIGN_IN_SECTIONS = ['password', 'staff-sign-in'] as const;

/** Where the page reloads after the language changed, to say so in it (`?language=saved`). */
export const LANGUAGE_SAVED_PATH = withSection(
  '/account/preferences?language=saved',
  LANGUAGE_AND_TIME_SECTION,
);

/** Where the page reloads after the time zone changed, to say so in it (`?timeZone=saved`). */
export const TIME_ZONE_SAVED_PATH = withSection(
  '/account/preferences?timeZone=saved',
  LANGUAGE_AND_TIME_SECTION,
);

/** Where the page reloads after the time format changed, to say so in it (`?timeFormat=saved`). */
export const TIME_FORMAT_SAVED_PATH = withSection(
  '/account/preferences?timeFormat=saved',
  LANGUAGE_AND_TIME_SECTION,
);

/**
 * Where the email verification link comes back to: the Profile card, saying
 * it worked (Better Auth adds `error=<code>` before the anchor when it
 * didn't).
 */
export const VERIFIED_RETURN_PATH = withSection('/account?verified=1', PROFILE_SECTION);
