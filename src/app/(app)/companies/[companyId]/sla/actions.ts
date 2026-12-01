/**
 * @file Server actions for a company's SLA tab: giving the company an SLA,
 * another one, or none.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field from '@/lib/form-data';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import { setCompanySla } from '@/server/slas';

/** The select's value for no SLA (a select's option can't be empty). */
const NO_SLA = 'none';

/**
 * Gives a company an SLA, another one, or none.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `company` (its ID) and `sla` (an SLA's ID, or `none`).
 * @returns A confirmation, or why it failed.
 */
export async function setCompanySlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const chosen = field(formData, 'sla');
    const { changed } = await setCompanySla(appContext, actor, {
      company: field(formData, 'company'),
      sla: chosen === NO_SLA ? '' : chosen,
    });
    refresh();
    const t = await getTranslations('slas.company');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}
