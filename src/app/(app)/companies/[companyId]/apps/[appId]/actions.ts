/**
 * @file The server action that disconnects someone from a company's own app,
 * on the app's page (decision 0106).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { disconnectFromApp } from '@/server/oauth';

/**
 * Disconnects someone from the app; they're told by email.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company` (its URL name), `app` and `connection` (their IDs).
 * @returns A confirmation, or why it failed.
 */
export default async function disconnectFromAppAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await disconnectFromApp(appContext, actor, {
      company: field(formData, 'company'),
      app: field(formData, 'app'),
      connection: field(formData, 'connection'),
    });
    refresh();
    const t = await getTranslations('apps.people');
    return { ok: true, message: t('disconnectedPlain') };
  });
}
