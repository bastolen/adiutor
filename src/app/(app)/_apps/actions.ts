/**
 * @file Server actions for an Apps card, on Settings' Integrations tab and a
 * company's Apps tab, and an app's page: adding, changing, renewing the
 * secret of and removing an app (decisions 0086 and 0106). Each form says in
 * `company` whose app it is; the services check the right to it. A change that
 * needs a recent second step sends the person to confirm it first, and back
 * to the card (`confirmFirstIfNeeded`).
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
import { appCardPath, appPath } from './paths';

/**
 * Whose app a form is about.
 *
 * @param formData - Field `company`: the company's URL name, empty for the staff's own apps.
 * @returns The company, or `null` for the staff.
 */
function companyOf(formData: FormData): string | null {
  return field(formData, 'company') || null;
}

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
 * Who an app of the staff's is for; a company's form has no such field.
 *
 * @param formData - Field `audience`.
 * @returns The choice, or `undefined` without the field.
 */
function audienceOf(formData: FormData): string | undefined {
  return formData.has('audience') ? field(formData, 'audience') : undefined;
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
 * @param formData - Fields `company` and `app`.
 * @returns The page's path.
 */
function appPage(formData: FormData): string {
  return appPath(companyOf(formData), field(formData, 'app'));
}

/**
 * Adds an app.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company`, `name`, `audience` (the staff's own apps only), `kind`, `access` and `redirectUris`.
 * @returns Its client ID and its secret (shown once; `null` for an app on a
 *   device), or why it failed.
 */
export async function addAppAction(
  _previous: ActionResult<{ clientId: string; secret: string | null }> | null,
  formData: FormData,
): Promise<ActionResult<{ clientId: string; secret: string | null }>> {
  return runAction(async () => {
    const actor = await getActor();
    const company = companyOf(formData);
    const { app, secret } = await confirmFirstIfNeeded(formData, appCardPath(company), () =>
      addApp(
        appContext,
        actor,
        {
          name: field(formData, 'name'),
          audience: audienceOf(formData),
          kind: field(formData, 'kind'),
          scopes: scopesOf(formData),
          redirectUris: redirectUrisOf(formData),
        },
        company,
      ),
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
 * @param formData - Fields `company`, `app`, `name`, `audience` and `audienceFrom` (the staff's own apps only), `access` and `redirectUris`.
 * @returns A confirmation that says how many people were disconnected, or why it failed.
 */
export async function editAppAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { disconnected } = await confirmFirstIfNeeded(formData, appPage(formData), () =>
      editApp(
        appContext,
        actor,
        field(formData, 'app'),
        {
          name: field(formData, 'name'),
          audience: audienceOf(formData),
          audienceFrom: field(formData, 'audienceFrom') || undefined,
          scopes: scopesOf(formData),
          redirectUris: redirectUrisOf(formData),
        },
        companyOf(formData),
      ),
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
 * @param formData - Fields `company` and `app`.
 * @returns The new secret (shown once), or why it failed.
 */
export async function renewAppSecretAction(
  _previous: ActionResult<{ secret: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ secret: string }>> {
  return runAction(async () => {
    const actor = await getActor();
    const { secret } = await confirmFirstIfNeeded(formData, appPage(formData), () =>
      renewAppSecret(appContext, actor, field(formData, 'app'), companyOf(formData)),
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
 * @param formData - Fields `company` and `app`.
 * @returns Why it failed; on success it goes to the list.
 */
export async function removeAppAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const result = await runAction(async () => {
    const actor = await getActor();
    await removeApp(appContext, actor, field(formData, 'app'), companyOf(formData));
    return { ok: true };
  });
  if (result.ok) {
    refresh();
    redirect(appCardPath(companyOf(formData), '?appRemoved=1'));
  }
  return result;
}
