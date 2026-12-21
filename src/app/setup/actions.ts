/**
 * @file Server action of the setup's first step: the first Admin's account.
 */
'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import { auth } from '@/lib/auth';
import field from '@/lib/form-data';
import requestLocale from '@/lib/i18n/request-locale';
import { setupPath } from '@/lib/setup';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import markActingAsChanged from '@/server/auth/acting-as-changed';
import { ServiceError } from '@/server/errors';
import { setUpPlatform } from '@/server/setup';

/** What the form learns when the action didn't fail but made no account. */
interface SetupActionData {
  /** Someone else made the first account in the meantime, so this form can't work any more. */
  taken: true;
}

/**
 * Makes the first Admin's account and starts the guided setup, in the
 * language the page was shown in (their browser's, as nothing is set up
 * yet), which is Adiutor's default too until the Basics step asks, with
 * their browser's time zone as Adiutor's default zone and their own. Then
 * signs them in and opens the next step, which loads afresh in every tab of
 * the browser (`markActingAsChanged`). Only on a fresh install: refused once
 * setup is done or any account exists, even if the form is posted directly,
 * so it never promotes an existing account.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name`, `email`, `password` and `timeZone` (the browser's, which may
 *   be empty).
 * @returns Why it failed, or that someone else was first; on success, redirects instead.
 */
export default async function setupAction(
  _previous: ActionResult<SetupActionData> | null,
  formData: FormData,
): Promise<ActionResult<SetupActionData>> {
  return runAction<SetupActionData>(async () => {
    const password = field(formData, 'password');
    const locale = await requestLocale();
    let email: string;
    try {
      ({ email } = await setUpPlatform(appContext, {
        defaultLocale: locale,
        adminLocale: locale,
        timeZone: field(formData, 'timeZone'),
        name: field(formData, 'name'),
        email: field(formData, 'email'),
        password,
      }));
    } catch (error) {
      if (error instanceof ServiceError && error.key === 'errors.setup.alreadySetUp') {
        return { ok: true, data: { taken: true } };
      }
      throw error;
    }
    await auth.api.signInEmail({
      body: { email, password },
      headers: await headers(),
    });
    await markActingAsChanged();
    return redirect(setupPath('security'));
  });
}
