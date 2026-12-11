/**
 * @file Server action of a held mail's page (decision 0075): the button that
 * raises the mail as a request. Its messages are in the request's language.
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import { heldMailPath } from '@/lib/incoming-mail';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { confirmHeldMail } from '@/server/incoming-mail';

/**
 * Raises the held mail through its link, as the person it was made for
 * (`confirmHeldMail`), in the company they chose, then shows the link's page
 * again, which says what happened: raised, or why it can't be raised. It
 * refreshes before it redirects, so pages Next kept alive in this browser
 * (the list of requests, for someone signed in) show the new request.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `token`, and `company` when the person chose one.
 * @returns Why it failed (no company chosen, too many tries or requests, or
 *   a refusal although the link could still be confirmed, such as a company
 *   deactivated meanwhile); otherwise redirects instead.
 */
export async function confirmHeldMailAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const token = field(formData, 'token');
    await confirmHeldMail(appContext, token, { company: field(formData, 'company') || null });
    refresh();
    redirect(heldMailPath(token));
  });
}
