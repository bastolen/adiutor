/**
 * @file Server actions for the Apps card of Settings' Integrations tab and an
 * app's page: adding, changing, renewing the secret of and removing an app
 * (decision 0086). A change that needs the staff Admin's recent second step
 * sends them to confirm it first, and back to the card (`confirmFirstIfNeeded`).
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import type { ApiScope } from '@/lib/api-tokens';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { addApp, editApp, removeApp, renewAppSecret } from '@/server/oauth';

import confirmFirstIfNeeded from '../_people/confirm-grant';

/** The list's card, where the step-up page comes back to without a `returnTo`. */
const APPS_CARD = '/admin/settings/integrations#oauth-apps';

/**
 * What an app may ask for, from the form's `access` choice.
 *
 * @param formData - Field `access`: `read` or `write` (which includes reading).
 * @returns The scopes.
 */
function scopesOf(formData: FormData): ApiScope[] {
  return field(formData, 'access') === 'write' ? ['read', 'write'] : ['read'];
}

/**
 * The redirect addresses typed in the textarea, one per line (the service
 * trims them and leaves out empty lines and repeats).
 *
 * @param formData - Field `redirectUris`.
 * @returns The lines.
 */
function redirectUrisOf(formData: FormData): string[] {
  return field(formData, 'redirectUris').split(/\r?\n/);
}

/**
 * An app's page, where its step-up comes back to without a `returnTo`.
 *
 * @param formData - Field `app`.
 * @returns The page's path.
 */
function appPage(formData: FormData): string {
  return `/admin/settings/apps/${encodeURIComponent(field(formData, 'app'))}`;
}

/**
 * Adds an app.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `name`, `audience`, `kind`, `access` and `redirectUris`.
 * @returns Its client ID and its secret (shown once; `null` for an app on a
 *   device), or why it failed.
 */
export async function addAppAction(
  _previous: ActionResult<{ clientId: string; secret: string | null }> | null,
  formData: FormData,
): Promise<ActionResult<{ clientId: string; secret: string | null }>> {
  return runAction(async () => {
    const actor = await getActor();
    const { app, secret } = await confirmFirstIfNeeded(formData, APPS_CARD, () =>
      addApp(appContext, actor, {
        name: field(formData, 'name'),
        audience: field(formData, 'audience'),
        kind: field(formData, 'kind'),
        scopes: scopesOf(formData),
        redirectUris: redirectUrisOf(formData),
      }),
    );
    refresh();
    const t = await getTranslations('apps.add');
    return { ok: true, message: t('added'), data: { clientId: app.id, secret } };
  });
}

/**
 * Changes an app (never its kind).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `app`, `name`, `audience`, `access` and `redirectUris`.
 * @returns A confirmation that says how many people were disconnected, or why it failed.
 */
export async function editAppAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { disconnected } = await confirmFirstIfNeeded(formData, appPage(formData), () =>
      editApp(appContext, actor, field(formData, 'app'), {
        name: field(formData, 'name'),
        audience: field(formData, 'audience'),
        scopes: scopesOf(formData),
        redirectUris: redirectUrisOf(formData),
      }),
    );
    refresh();
    const t = await getTranslations('apps.edit');
    return { ok: true, message: t('saved', { count: disconnected }) };
  });
}

/**
 * Renews a confidential app's client secret.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `app`.
 * @returns The new secret (shown once), or why it failed.
 */
export async function renewAppSecretAction(
  _previous: ActionResult<{ secret: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ secret: string }>> {
  return runAction(async () => {
    const actor = await getActor();
    const { secret } = await confirmFirstIfNeeded(formData, appPage(formData), () =>
      renewAppSecret(appContext, actor, field(formData, 'app')),
    );
    refresh();
    const t = await getTranslations('apps.renew');
    return { ok: true, message: t('renewed'), data: { secret } };
  });
}

/**
 * Removes an app, disconnecting everyone who connected it, then goes back to
 * the list, which says so.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `app`.
 * @returns Why it failed; on success it goes to the list.
 */
export async function removeAppAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await getActor();
    await removeApp(appContext, actor, field(formData, 'app'));
    return { ok: true };
  });
  if (result.ok) {
    refresh();
    redirect('/admin/settings/integrations?appRemoved=1#oauth-apps');
  }
  return result;
}
