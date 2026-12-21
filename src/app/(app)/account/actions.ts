/**
 * @file Server actions for the Profile and Preferences tabs of the account
 * (name, picture and email verification; language, time zone, time format and
 * emails about requests). They go through Better Auth, so its rules apply. Their messages
 * are in the request's language. The Security tab's actions are in
 * `./security/actions.ts`, and the Activity tab's in `./activity/actions.ts`.
 */
'use server';

import { isAPIError } from 'better-auth/api';
import { refresh } from 'next/cache';
import { cookies, headers } from 'next/headers';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import { auth } from '@/lib/auth';
import field from '@/lib/form-data';
import localeCookieOptions from '@/lib/i18n/locale-cookie';
import { LOCALE_COOKIE } from '@/lib/i18n/locales';
import timeFormatCookieOptions from '@/lib/i18n/time-format-cookie';
import { TIME_FORMAT_COOKIE } from '@/lib/i18n/time-formats';
import timeZoneCookieOptions from '@/lib/i18n/time-zone-cookie';
import { TIME_ZONE_COOKIE } from '@/lib/i18n/time-zones';
import { nameSchema } from '@/lib/validation';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { assertNotSignedInAs, getActor } from '@/server/authz';
import { setOwnHoursEmails } from '@/server/people/hours-emails';
import setOwnLocale from '@/server/people/own-locale';
import setOwnTimeFormat from '@/server/people/own-time-format';
import saveFirstTimeZone, { setOwnTimeZone } from '@/server/people/own-time-zone';
import { setOwnPicture } from '@/server/people/pictures';
import { setOwnNewRequestEmails, setOwnRequestEmails } from '@/server/people/request-emails';
import { setOwnTaskEmails } from '@/server/people/task-emails';
import { assertRateLimit, RATE_LIMITS } from '@/server/rate-limit';

import { VERIFIED_RETURN_PATH } from './account-sections';

/**
 * Saves the signed-in user's language choice with their account, so emails
 * reach them in it, and in this browser's language cookie. Default saves no
 * language and deletes the cookie, so both follow Adiutor's default language.
 * The dialog then loads the page afresh (`LANGUAGE_SAVED_PATH`), so every part
 * of it, and every page kept alive, shows the new language at once; that
 * page says it's saved, so the result has no message.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `locale`: a language, or `FOLLOW_DEFAULT`.
 * @returns Success, or why it failed.
 */
export async function saveLanguageAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const locale = await setOwnLocale(appContext, actor, field(formData, 'locale'));
    const cookieStore = await cookies();
    if (locale) {
      cookieStore.set(LOCALE_COOKIE, locale, localeCookieOptions());
    } else {
      cookieStore.delete(LOCALE_COOKIE);
    }
    return { ok: true };
  });
}

/**
 * Saves the signed-in user's time zone with their account, so every page and
 * email shows times in it, and in this browser's time zone cookie. The dialog
 * then loads the page afresh (`TIME_ZONE_SAVED_PATH`), so every page kept
 * alive shows the new times at once; that page says it's saved, so the result
 * has no message.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `timeZone`: an IANA zone, e.g. `Europe/Amsterdam`.
 * @returns Success, or why it failed.
 */
export async function saveTimeZoneAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const timeZone = await setOwnTimeZone(appContext, actor, field(formData, 'timeZone'));
    (await cookies()).set(TIME_ZONE_COOKIE, timeZone, timeZoneCookieOptions());
    return { ok: true };
  });
}

/**
 * Saves the signed-in user's time format with their account, so every page
 * and email writes times with it, and in this browser's time format cookie.
 * Following the default saves none and deletes the cookie. The row then loads
 * the page afresh (`TIME_FORMAT_SAVED_PATH`), so no page kept alive shows
 * times the old way; that page says it's saved, so the result has no message.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `timeFormat`: `12h`, `24h` or `FOLLOW_DEFAULT`.
 * @returns Success, or why it failed.
 */
export async function saveTimeFormatAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const timeFormat = await setOwnTimeFormat(appContext, actor, field(formData, 'timeFormat'));
    const cookieStore = await cookies();
    if (timeFormat) {
      cookieStore.set(TIME_FORMAT_COOKIE, timeFormat, timeFormatCookieOptions());
    } else {
      cookieStore.delete(TIME_FORMAT_COOKIE);
    }
    return { ok: true };
  });
}

/**
 * Saves the zone the browser shows as the signed-in user's, the first time
 * they're signed in (`SaveBrowserTimeZone`, in the navigation), and makes this
 * browser's time zone cookie mirror the account's zone: the one saved now, or
 * one saved before (another browser may have been first). Never overwrites a
 * saved zone Adiutor accepts (`saveFirstTimeZone`). The page loads afresh
 * afterwards when the zone it shows differs.
 *
 * @param browserZone - The browser's zone, e.g. `Europe/Amsterdam`.
 * @returns The account's zone (`null` when it still has none), or why it failed.
 */
export async function saveBrowserTimeZoneAction(
  browserZone: string,
): Promise<ActionResult<string | null>> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const timeZone = await saveFirstTimeZone(appContext, actor, browserZone);
    if (timeZone) {
      (await cookies()).set(TIME_ZONE_COOKIE, timeZone, timeZoneCookieOptions());
    }
    return { ok: true, data: timeZone };
  });
}

/**
 * Saves which picture the signed-in user shows: the picture of one of their
 * connected accounts, or their initials. The page is refreshed, so the new
 * picture shows wherever they appear on it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `picture`: `initials` or a provider ID.
 * @returns A confirmation, or why it failed.
 */
export async function savePictureAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    await setOwnPicture(appContext, actor, field(formData, 'picture'));
    refresh();
    const t = await getTranslations('account');
    return { ok: true, message: t('profile.pictureSaved') };
  });
}

/**
 * Changes the signed-in user's display name.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `name`.
 * @returns A confirmation, or why it failed.
 */
export async function updateNameAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    // Better Auth would rename the session's own user: a staff member signed in as someone.
    assertNotSignedInAs(await getActor({ allowMissingMfa: true }));
    const name = nameSchema.parse(field(formData, 'name'));
    await auth.api.updateUser({ body: { name }, headers: await headers() });
    refresh();
    const t = await getTranslations('account');
    return { ok: true, message: t('profile.nameSaved') };
  });
}

/**
 * Emails the signed-in user a link that verifies their address, which comes
 * back to the Profile card (`VERIFIED_RETURN_PATH`). Better Auth only sends it
 * for the signed-in user's own, unverified address.
 *
 * @returns A confirmation, or why it failed.
 */
export async function sendVerificationAction(): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    assertNotSignedInAs(actor);
    const t = await getTranslations('account');
    if (actor.emailVerified) {
      return { ok: true, message: t('profile.alreadyVerified') };
    }
    await assertRateLimit(
      appContext,
      `verification-email:user:${actor.id}`,
      RATE_LIMITS.verificationEmailsPerUser,
    );
    try {
      await auth.api.sendVerificationEmail({
        body: { email: actor.email, callbackURL: VERIFIED_RETURN_PATH },
        headers: await headers(),
      });
    } catch (error) {
      if (isAPIError(error)) {
        return { ok: false, message: t('profile.verificationFailed') };
      }
      throw error;
    }
    return { ok: true, message: t('profile.verificationSent', { email: actor.email }) };
  });
}

/**
 * Turns emails about requests on or off for the signed-in user
 * (`setOwnRequestEmails`). The page is refreshed, so the row shows what's
 * set.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `enabled`: `yes` to turn them on, `no` to turn them off.
 * @returns A confirmation, or why it failed.
 */
export async function requestEmailsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const on = field(formData, 'enabled') === 'yes';
    await setOwnRequestEmails(appContext, actor, on);
    refresh();
    const t = await getTranslations('account');
    return {
      ok: true,
      message: on ? t('profile.requestEmailsTurnedOn') : t('profile.requestEmailsTurnedOff'),
    };
  });
}

/**
 * Turns emails about new requests on or off for the signed-in staff member
 * (`setOwnNewRequestEmails`, the staff who work on requests only). The page
 * is refreshed, so the row shows what's set.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `enabled`: `yes` to turn them on, `no` to turn them off.
 * @returns A confirmation, or why it failed.
 */
export async function newRequestEmailsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const on = field(formData, 'enabled') === 'yes';
    await setOwnNewRequestEmails(appContext, actor, on);
    refresh();
    const t = await getTranslations('account');
    return {
      ok: true,
      message: on ? t('profile.newRequestEmailsTurnedOn') : t('profile.newRequestEmailsTurnedOff'),
    };
  });
}

/**
 * Turns emails about tasks on or off for the signed-in user
 * (`setOwnTaskEmails`). The page is refreshed, so the row shows what's set.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `enabled`: `yes` to turn them on, `no` to turn them off.
 * @returns A confirmation, or why it failed.
 */
export async function taskEmailsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const on = field(formData, 'enabled') === 'yes';
    await setOwnTaskEmails(appContext, actor, on);
    refresh();
    const t = await getTranslations('account');
    return {
      ok: true,
      message: on ? t('profile.taskEmailsTurnedOn') : t('profile.taskEmailsTurnedOff'),
    };
  });
}

/**
 * Turns the emails about reserved hours on or off for the signed-in user
 * (`setOwnHoursEmails`: the staff who keep reserved hours, and the Admins of a
 * company with a bundle, while logging time is on). The page is refreshed,
 * so the row shows what's set.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `enabled`: `yes` to turn them on, `no` to turn them off.
 * @returns A confirmation, or why it failed.
 */
export async function hoursEmailsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingMfa: true });
    const on = field(formData, 'enabled') === 'yes';
    await setOwnHoursEmails(appContext, actor, on);
    refresh();
    const t = await getTranslations('account');
    return {
      ok: true,
      message: on ? t('profile.hoursEmailsTurnedOn') : t('profile.hoursEmailsTurnedOff'),
    };
  });
}
