/**
 * @file Server action for a company's Data tab (decision 0102): asking for a
 * copy of the company's data.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { startCompanyCopy } from '@/server/company-copy';

import confirmFirstIfNeeded from '../../../_people/confirm-grant';
import refreshOnConflict from '../../../refresh-on-conflict';

/**
 * Starts a copy of the company's data (`startCompanyCopy`). Without a recent
 * confirmation, it sends them to confirm it's them first.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company` (its URL name), `returnTo` and `kind`: `staff` for the
 *   staff's copy, anything else or nothing for the company's.
 * @returns A confirmation, or why it failed.
 */
export default async function makeCopyAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const company = field(formData, 'company');
    // Only a staff Admin is offered the choice; the service checks the kind's permission.
    const kind = field(formData, 'kind') === 'staff' ? 'staff' : 'company';
    await confirmFirstIfNeeded(
      formData,
      `/companies/${encodeURIComponent(company)}/data#company-copies`,
      () => refreshOnConflict(startCompanyCopy(appContext, actor, { company, kind })),
    );
    refresh();
    const t = await getTranslations('companies.data');
    return { ok: true, message: t('started') };
  });
}
