/**
 * @file Server actions for the company settings page.
 */
'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import getReaderTimes from '@/lib/i18n/request-times';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { setCompanyActive, updateCompany } from '@/server/people/companies';
import { cancelCompanyDeletion, planCompanyDeletion } from '@/server/people/company-deletion';

import confirmFirstIfNeeded from '../../../_people/confirm-grant';
import refreshOnConflict from '../../../refresh-on-conflict';

/**
 * Saves the company's name or its URL name, whichever the form has; the other
 * stays as it is. A new URL name, this one or one a colleague saved since the
 * page was opened, moves the company to a new address, so the page follows it
 * there (`?saved=1` confirms it on arrival) instead of reloading the old one,
 * which no longer resolves. It
 * refreshes first there too: Next drops the pages it kept alive only for an
 * action that refreshes, and they still show the old name and link to the
 * old address.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `companyId`, `address` (the URL name the page was opened with), and
 *   `name` or `slug`.
 * @returns A confirmation, or why it failed.
 */
export async function updateCompanyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { slug } = await updateCompany(appContext, actor, {
      companyId: field(formData, 'companyId'),
      name: formData.has('name') ? field(formData, 'name') : undefined,
      slug: formData.has('slug') ? field(formData, 'slug') : undefined,
    });
    // Before the redirect too: only a refresh drops the pages kept alive, which show the old name.
    refresh();
    // The old address no longer resolves: follow the company to its new one (`runAction` passes
    // the redirect on).
    if (slug !== field(formData, 'address')) {
      redirect(`/companies/${slug}/settings?saved=1`);
    }
    const t = await getTranslations('companies.settings');
    return { ok: true, message: t('saved') };
  });
}

/**
 * Deactivates or reactivates the company.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `companyId` and `active` (`"true"` or `"false"`).
 * @returns A confirmation, or why it failed.
 */
export async function setActiveAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const active = field(formData, 'active') === 'true';
    await setCompanyActive(appContext, actor, { companyId: field(formData, 'companyId'), active });
    refresh();
    const t = await getTranslations('companies.settings.danger');
    return {
      ok: true,
      message: active ? t('reactivate.done') : t('deactivate.done'),
    };
  });
}

/**
 * Plans to delete the company for good (`planCompanyDeletion`). Without a
 * recent confirmation, it sends the staff Admin to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company` (its ID), `confirmName`, `deleteAccounts` (only there when
 *   the box is ticked) and `returnTo`.
 * @returns A confirmation that says when, or why it failed.
 */
export async function planDeletionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const company = field(formData, 'company');
    const { name, dueAt } = await confirmFirstIfNeeded(
      formData,
      `/companies/${encodeURIComponent(company)}/settings#delete-company`,
      () =>
        refreshOnConflict(
          planCompanyDeletion(appContext, actor, {
            company,
            confirmName: field(formData, 'confirmName'),
            deleteAccounts: formData.has('deleteAccounts'),
          }),
        ),
    );
    refresh();
    const [t, times] = await Promise.all([
      getTranslations('companies.settings.deletion'),
      getReaderTimes(),
    ]);
    return { ok: true, message: t('done', { name, date: times.dateTime(dueAt) }) };
  });
}

/**
 * Cancels the company's planned deletion (`cancelCompanyDeletion`).
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `company` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function cancelDeletionAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await cancelCompanyDeletion(appContext, actor, { company: field(formData, 'company') });
    refresh();
    const t = await getTranslations('companies.deletion');
    return { ok: true, message: t('cancelled') };
  });
}
