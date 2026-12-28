/**
 * @file Server actions of the sign-in providers' rows on Settings' General
 * tab (decision 0096): saving a provider's credentials, once the
 * provider has accepted them, and turning its sign-in off. Both need a
 * recent confirmation first (to the step-up page and back to the card).
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import { providerLabel } from '@/lib/sign-in/oauth-providers';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { saveSignInProvider, turnOffSignInProvider } from '@/server/auth/provider-settings';
import { getActor } from '@/server/authz';

import confirmFirstIfNeeded from '../../../_people/confirm-grant';

/** The card, to come back to after confirming. */
const CARD = '/admin/settings#sign-in-providers';

/**
 * Tries a provider's client ID and secret with the provider and saves them,
 * which turns its sign-in on.
 *
 * @param _previous - The previous result (unused).
 * @param formData - The provider, client ID, client secret and, for one that has them, the directory.
 * @returns A confirmation, or why it failed.
 */
export async function saveSignInProviderAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const provider = field(formData, 'provider');
    await confirmFirstIfNeeded(formData, CARD, () =>
      saveSignInProvider(appContext, actor, {
        provider,
        clientId: field(formData, 'clientId'),
        clientSecret: field(formData, 'clientSecret'),
        directoryId: field(formData, 'directoryId'),
        accounts: field(formData, 'accounts'),
      }),
    );
    refresh();
    const t = await getTranslations('admin.settings.signInProviders');
    return { ok: true, message: t('saved', { provider: providerLabel(provider) }) };
  });
}

/**
 * Turns a provider's sign-in off: its saved credentials go.
 *
 * @param _previous - The previous result (unused).
 * @param formData - The provider.
 * @returns A confirmation, or why it failed.
 */
export async function turnOffSignInProviderAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const provider = field(formData, 'provider');
    await confirmFirstIfNeeded(formData, CARD, () =>
      turnOffSignInProvider(appContext, actor, provider),
    );
    refresh();
    const t = await getTranslations('admin.settings.signInProviders.turnOff');
    return { ok: true, message: t('done', { provider: providerLabel(provider) }) };
  });
}
