/**
 * @file Server action of the setup's Basics step.
 */
'use server';

import { cookies } from 'next/headers';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import localeCookieOptions from '@/lib/i18n/locale-cookie';
import { LOCALE_COOKIE } from '@/lib/i18n/locales';
import requestLocale from '@/lib/i18n/request-locale';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { saveSetupBasics } from '@/server/setup';

/**
 * Saves the name, languages, time zone and time format, and marks the step
 * done. When the Admin's own language was saved with their account (they
 * chose another default than the one they're reading), this browser gets its
 * cookie too, as if they had chosen it. The form then loads the next page
 * afresh, since the name, the language and the times are on every page.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name`, `defaultLocale`, `offered` (one per language that's on),
 *   `defaultTimeZone` and `defaultTimeFormat`.
 * @returns Whether it was saved, or why not.
 */
export default async function saveBasicsAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor({ allowMissingBasics: true });
    const ownLocale = await saveSetupBasics(appContext, actor, {
      name: field(formData, 'name'),
      defaultLocale: field(formData, 'defaultLocale'),
      offered: formData.getAll('offered').filter((value) => typeof value === 'string'),
      timeZone: field(formData, 'defaultTimeZone'),
      timeFormat: field(formData, 'defaultTimeFormat'),
      pageLocale: await requestLocale(),
    });
    if (ownLocale) {
      (await cookies()).set(LOCALE_COOKIE, ownLocale, localeCookieOptions());
    }
    return { ok: true };
  });
}
