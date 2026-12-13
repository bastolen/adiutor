/**
 * @file Server actions for the SLAs tab of Settings (decision 0061): adding,
 * editing, archiving and restoring SLAs, and the business hours and closed
 * days their times are counted with.
 */
'use server';

import { refresh } from 'next/cache';
import { getTranslations } from 'next-intl/server';

import type { ActionResult } from '@/lib/action-result';
import field, { fieldValues, textFields } from '@/lib/form-data';
import { SLA_TIMES_MAX_TYPES } from '@/lib/input-rules';
import runAction from '@/server/action-result';
import appContext from '@/server/app-context';
import { getActor } from '@/server/authz';
import {
  addClosedDay,
  addSla,
  archiveSla,
  removeClosedDay,
  restoreSla,
  setBusinessHours,
  type SlaInput,
  updateSla,
} from '@/server/slas';

/**
 * Reads the SLA dialog's fields: the name, and per type its counting and
 * times. The form is read in one pass, with at most one type past the
 * limit, which the service then refuses: it's read before the service
 * checks who sent it, so a crafted form can't make it costly.
 *
 * @param formData - Fields `name`, `types` (each type's key, once per type), and per type
 *   `counting.<key>`, `responseHours.<key>`, `responseMinutes.<key>`, `resolutionHours.<key>` and
 *   `resolutionMinutes.<key>`.
 * @returns The SLA's input.
 */
function slaInput(formData: FormData): SlaInput {
  const fields = textFields(formData);
  const types = [...new Set(fieldValues(formData, 'types'))].slice(0, SLA_TIMES_MAX_TYPES + 1);
  /**
   * One of a type's fields.
   *
   * @param name - The field's name before the type's key.
   * @param type - The type's key.
   * @returns Its value, or an empty string when it's missing.
   */
  const of = (name: string, type: string) => fields.get(`${name}.${type}`) ?? '';
  return {
    name: fields.get('name') ?? '',
    times: types.map((type) => ({
      type,
      counting: of('counting', type),
      responseHours: of('responseHours', type),
      responseMinutes: of('responseMinutes', type),
      resolutionHours: of('resolutionHours', type),
      resolutionMinutes: of('resolutionMinutes', type),
    })),
  };
}

/**
 * Adds an SLA with its name and times.
 *
 * @param _previous - The previous result (unused).
 * @param formData - The dialog's fields (see `slaInput`).
 * @returns A confirmation, or why it failed.
 */
export async function addSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addSla(appContext, actor, slaInput(formData));
    refresh();
    const t = await getTranslations('admin.settings.slas.list');
    return { ok: true, message: t('added') };
  });
}

/**
 * Edits an SLA's name and times.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `sla` (its ID), and the dialog's fields (see `slaInput`).
 * @returns A confirmation, or why it failed.
 */
export async function updateSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await updateSla(appContext, actor, {
      sla: field(formData, 'sla'),
      ...slaInput(formData),
    });
    refresh();
    const t = await getTranslations('admin.settings.slas.list');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Archives an SLA. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `sla` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function archiveSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await archiveSla(appContext, actor, { sla: field(formData, 'sla') });
    refresh();
    const t = await getTranslations('admin.settings.slas.list');
    return { ok: true, message: t('archivedDone', { name }) };
  });
}

/**
 * Restores an archived SLA. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `sla` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function restoreSlaAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await restoreSla(appContext, actor, { sla: field(formData, 'sla') });
    refresh();
    const t = await getTranslations('admin.settings.slas.list');
    return { ok: true, message: t('restored', { name }) };
  });
}

/**
 * Sets the business hours and working days.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `opensAt` and `closesAt` (`HH:MM`), and `workingDays` (one per day,
 *   from Monday, 1).
 * @returns A confirmation, or why it failed.
 */
export async function setBusinessHoursAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { changed } = await setBusinessHours(appContext, actor, {
      opensAt: field(formData, 'opensAt'),
      closesAt: field(formData, 'closesAt'),
      workingDays: fieldValues(formData, 'workingDays'),
    });
    refresh();
    const t = await getTranslations('admin.settings.slas.businessHours');
    return { ok: true, message: t('saved', { changed: changed ? 'yes' : 'no' }) };
  });
}

/**
 * Adds a closed day.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Fields `day` (`YYYY-MM-DD`) and `name`.
 * @returns A confirmation, or why it failed.
 */
export async function addClosedDayAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    await addClosedDay(appContext, actor, {
      day: field(formData, 'day'),
      name: field(formData, 'name'),
    });
    refresh();
    const t = await getTranslations('admin.settings.slas.closedDays');
    return { ok: true, message: t('added') };
  });
}

/**
 * Removes a closed day. The confirmation names it as the service found it.
 *
 * @param _previous - The previous result (unused).
 * @param formData - Field `closedDay` (its ID).
 * @returns A confirmation, or why it failed.
 */
export async function removeClosedDayAction(
  _previous: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await getActor();
    const { name } = await removeClosedDay(appContext, actor, {
      closedDay: field(formData, 'closedDay'),
    });
    refresh();
    const t = await getTranslations('admin.settings.slas.closedDays');
    return { ok: true, message: t('removed', { name }) };
  });
}
