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
import { DEFAULT_SIGNED_IN_PATH } from '@/lib/redirect';
import { leftSetupPath } from '@/lib/setup';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { readSetupGuide, saveSetupBasics, setupProgressOf } from '@/server/setup';

/**
 * Saves the name, languages, time zone and time format, and marks the step
 * done. When the Admin's own language was saved with their account (they
 * chose another default than the one they're reading), this browser gets its
 * cookie too, as if they had chosen it. The form then loads the next page
 * afresh, since the name, the language and the times are on every page: the
 * first step that's left, or the dashboard once none is (also on an
 * installation without a guided setup, whose Admin came from Settings).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name`, `defaultLocale`, `offered` (one per language that's on),
 *   `defaultTimeZone` and `defaultTimeFormat`.
 * @returns The page to go on with, or why it wasn't saved.
 */
export default async function saveBasicsAction(
  _previous: ActionResult<string> | null,
  formData: FormData,
): Promise<ActionResult<string>> {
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
    const progress = setupProgressOf(actor, await readSetupGuide(appContext.db));
    return { ok: true, data: leftSetupPath(progress) ?? DEFAULT_SIGNED_IN_PATH };
  });
}
