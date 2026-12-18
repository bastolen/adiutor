/**
 * @file Server actions for a company's Hours tab (decision 0068): adding,
 * changing and removing a bundle of reserved hours. A change or removal sends
 * the version the page showed; when the bundle changed meanwhile, nothing is
 * saved and the page is refreshed all the same, so it shows the bundle as
 * it is.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { addBundle, type BundleInput, changeBundle, removeBundle } from '@/server/hours';

import refreshOnConflict from '../../../refresh-on-conflict';

/**
 * Reads the bundle form's fields.
 *
 * @param formData - The form's fields.
 * @returns The fields as the services take them.
 */
function bundleFields(formData: FormData): BundleInput {
  return {
    company: field(formData, 'company'),
    hours: field(formData, 'hours'),
    minutes: field(formData, 'minutes'),
    startsOn: field(formData, 'startsOn'),
    endsOn: field(formData, 'endsOn'),
    reference: field(formData, 'reference'),
    note: field(formData, 'note'),
  };
}

/**
 * Reads the version a form sends back: anything that isn't one can't match,
 * so the change is refused as made meanwhile.
 *
 * @param formData - The form's fields.
 * @returns The version, or `-1`.
 */
function sentVersion(formData: FormData): number {
  const version = Number(field(formData, 'version'));
  return Number.isSafeInteger(version) ? version : -1;
}

/**
 * Adds a bundle of reserved hours to a company.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company` (its ID), `hours`, `minutes`, `startsOn`, `endsOn` (empty
 *   for none), `reference` and `note`.
 * @returns A confirmation, or why it failed.
 */
export async function addBundleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addBundle(appContext, actor, bundleFields(formData));
    refresh();
    const t = await getTranslations('companies.hours');
    return { ok: true, message: t('added') };
  });
}

/**
 * Changes a bundle of reserved hours. The dialog keeps the version it opened
 * with, so when the bundle changed meanwhile the page is refreshed and the
 * refusal says to close the dialog (`errors.hours.bundleChangedInDialog`).
 *
 * @param _previous - The previous result (unused).
 * @param formData - The fields of {@link addBundleAction}, with `bundle` (its ID) and `version`.
 * @returns A confirmation, or why it failed.
 */
export async function changeBundleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await refreshOnConflict(
      changeBundle(appContext, actor, {
        ...bundleFields(formData),
        bundle: field(formData, 'bundle'),
        version: sentVersion(formData),
      }),
      'errors.hours.bundleChangedInDialog',
    );
    refresh();
    const t = await getTranslations('companies.hours');
    return { ok: true, message: t('changedDone', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Removes a bundle of reserved hours: it stays listed, marked, and counts for nothing.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company` (its ID), `bundle` (its ID) and `version`.
 * @returns A confirmation, or why it failed.
 */
export async function removeBundleAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await refreshOnConflict(
      removeBundle(appContext, actor, {
        company: field(formData, 'company'),
        bundle: field(formData, 'bundle'),
        version: sentVersion(formData),
      }),
    );
    refresh();
    const t = await getTranslations('companies.hours');
    return { ok: true, message: t('removed') };
  });
}
