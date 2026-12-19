/**
 * @file Makes the browser's language, time zone and time format mirror the
 * account at sign-in: each one's cookie gets what the account saved, so the
 * app shows it on any browser. For an account on Default (no saved language)
 * the language cookie is removed, so the browser follows Adiutor's default
 * language too, and the time format cookie goes the same way for an account
 * that follows the default time format; for an account without a zone yet the
 * time zone cookie is removed, and the first page saves the browser's zone
 * (`SaveBrowserTimeZone`; docs/i18n.md, "Time zones").
 *
 * Signing in never saves any of them with the account. A language
 * cookie left in the browser says nothing about who picked it: signing out
 * keeps it, and every sign-in of an account with a saved language writes it.
 * Saving it would give the next person on a shared browser the last one's
 * language, for their screens and their emails, and undo a Default chosen in
 * another browser. A language is saved only when its owner picks it, signed
 * in (`setOwnLocale`; docs/i18n.md, "How the language is chosen", and
 * decision 0020). Rendering then reads only the cookies.
 */
import { eq } from 'drizzle-orm';

import { db } from '@/db';
import { user } from '@/db/schema';
import localeCookieOptions from '@/lib/i18n/locale-cookie';
import { isLocale, LOCALE_COOKIE } from '@/lib/i18n/locales';
import timeFormatCookieOptions from '@/lib/i18n/time-format-cookie';
import { isTimeFormat, TIME_FORMAT_COOKIE } from '@/lib/i18n/time-formats';
import timeZoneCookieOptions from '@/lib/i18n/time-zone-cookie';
import { isTimeZone, TIME_ZONE_COOKIE } from '@/lib/i18n/time-zones';

import { expireCookieIfSent } from './cookies';
import type { AuthHookContext } from './hook-context';

/**
 * Sets the language, time zone and time format cookies to what a user saved,
 * reading their row once. What they didn't save (an account on Default, one
 * without a zone yet, one that follows the default time format) loses the
 * cookie the browser sent for it, whatever it holds. Nothing is saved with the account. Called once a
 * sign-in's session is settled: never for a password whose code step is still
 * to come, so the password alone changes nothing.
 *
 * @param ctx - The endpoint context, after the request.
 * @param userId - The user who signed in.
 */
export default async function rememberPreferences(
  ctx: AuthHookContext,
  userId: string,
): Promise<void> {
  const [found] = await db
    .select({ locale: user.locale, timeZone: user.timeZone, timeFormat: user.timeFormat })
    .from(user)
    .where(eq(user.id, userId));
  if (!found) {
    return;
  }
  if (isLocale(found.locale)) {
    ctx.setCookie?.(LOCALE_COOKIE, found.locale, localeCookieOptions());
  } else {
    // On Default: a language left in this browser isn't this person's choice, so it goes.
    expireCookieIfSent(ctx, LOCALE_COOKIE);
  }
  if (isTimeZone(found.timeZone)) {
    ctx.setCookie?.(TIME_ZONE_COOKIE, found.timeZone, timeZoneCookieOptions());
  } else {
    // No zone yet: one left in this browser isn't this person's, so it goes.
    expireCookieIfSent(ctx, TIME_ZONE_COOKIE);
  }
  if (isTimeFormat(found.timeFormat)) {
    ctx.setCookie?.(TIME_FORMAT_COOKIE, found.timeFormat, timeFormatCookieOptions());
  } else {
    // Follows the default: a clock left in this browser isn't this person's choice, so it goes.
    expireCookieIfSent(ctx, TIME_FORMAT_COOKIE);
  }
}
