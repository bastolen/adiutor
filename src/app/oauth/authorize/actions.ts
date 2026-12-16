/**
 * @file Server action of the consent page (decision 0086): allowing the app.
 * It answers with the app's address rather than redirecting, because the
 * Content Security Policy only lets a form send to Adiutor itself
 * (`form-action 'self'`): the page goes there itself. Not allowing needs no
 * action: its link goes straight back to the app.
 */
'use server';

import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import { confirmChangeUrlFor } from '@/lib/sign-in/confirm-url';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { ServiceError } from '@/server/errors';
import { approveApp } from '@/server/oauth';

import { consentPath, paramsFromForm } from './consent-params';

/**
 * Allows the app for the signed-in person (`approveApp`), for the lifetime
 * they chose. When it needs a confirmation with their second step first, it
 * sends them to the step-up page, which comes back to this request.
 *
 * @param _previous - The previous result (unused).
 * @param formData - The request's parameters (hidden fields), `lifetime` and `returnTo`.
 * @returns The app's address with the code, or why it was refused.
 */
export async function allowAppAction(
  _previous: ActionResult<{ url: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ url: string }>> {
  return runAction(async () => {
    const actor = await getActor();
    const params = paramsFromForm(formData);
    try {
      const { url } = await approveApp(appContext, actor, params, field(formData, 'lifetime'));
      return { ok: true, data: { url } };
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'confirmation_required') {
        redirect(confirmChangeUrlFor(formData, consentPath(params)));
      }
      throw error;
    }
  });
}
