/**
 * @file Server action of the API card on Settings' Integrations tab: turning
 * access tokens for the API on or off (decision 0081).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import { setApiEnabled } from '@/server/api';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';

/**
 * Turns access tokens for the API on or off.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `enabled` (`yes` when ticked).
 * @returns A confirmation, or why it failed.
 */
export async function setApiEnabledAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await setApiEnabled(
      appContext,
      actor,
      field(formData, 'enabled') === 'yes',
    );
    refresh();
    const t = await getTranslations('admin.settings.api');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}
